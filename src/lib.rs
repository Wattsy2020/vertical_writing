use serde::Deserialize;
use std::{error::Error, sync::LazyLock};
use sudachi::{
    analysis::{stateful_tokenizer::StatefulTokenizer, Mode},
    config::Config,
    dic::{
        dictionary::JapaneseDictionary,
        storage::{Storage, SudachiDicData},
        subset::InfoSubset,
    },
};

pub type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[cfg(not(target_arch = "wasm32"))]
mod native;
#[cfg(target_arch = "wasm32")]
mod wasm;

const DICT_BYTES: usize = 76_637_367;
const DICT_SHA256: &str = "dbc496b5c2c58739142bcc03541fcc11c0f2507382c68b4cf9f39871daed42f7";

fn dictionary_config() -> Result<Config> {
    let mut config = Config::new_embedded()?;
    // The compact matrix reserves ID 1 for the original fallback ID 5968.
    let fallback = &mut config.oov_provider_plugins[1];
    fallback["leftId"] = 1.into();
    fallback["rightId"] = 1.into();
    Ok(config)
}

fn load_dictionary(config: &Config, storage: Storage) -> Result<JapaneseDictionary> {
    if storage.as_ref().len() != DICT_BYTES || storage.as_ref().as_ptr().align_offset(4) != 0 {
        return Err("Wrong dictionary size or alignment. Rebuild with build_native.py.".into());
    }
    Ok(JapaneseDictionary::from_cfg_storage_with_embedded_chardef(
        config,
        SudachiDicData::new(storage),
    )?)
}

fn split_words<'a>(text: &'a str, dictionary: &JapaneseDictionary) -> Result<Vec<&'a str>> {
    let mut tokenizer = StatefulTokenizer::new(dictionary, Mode::B);
    // Both fields are used by Sudachi's numeric joiner.
    tokenizer.set_subset(InfoSubset::POS_ID | InfoSubset::NORMALIZED_FORM);
    tokenizer.reset().push_str(text);
    tokenizer.do_tokenize()?;
    let tokens = tokenizer.into_morpheme_list()?;

    let mut words = Vec::with_capacity(tokens.len());
    let mut gap_start = None;
    for token in tokens.iter() {
        let start = token.begin();
        let word = text
            .get(start..token.end())
            .ok_or("Invalid word boundary")?;
        if word.is_empty() {
            continue;
        }
        // Match Python str.isspace(), including the ASCII separators.
        if word
            .chars()
            .all(|c| c.is_whitespace() || ('\x1c'..='\x1f').contains(&c))
        {
            // spaCy consumes a single space after a word as trailing whitespace.
            gap_start.get_or_insert_with(|| start + usize::from(start > 0 && word == " "));
            continue;
        }
        if let Some(gap) = gap_start.take() {
            if gap < start {
                words.push(&text[gap..start]);
            }
        }
        words.push(word);
    }
    if let Some(gap) = gap_start {
        if gap < text.len() {
            words.push(&text[gap..]);
        }
    }
    Ok(words)
}

#[derive(Deserialize)]
pub struct Limits {
    pub characters: usize,
    pub height: usize,
    pub bytes: usize,
    pub cells: usize,
}

pub static LIMITS: LazyLock<Limits> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../web/limits.json")).expect("valid build-time limits")
});

#[derive(Debug, PartialEq, Eq)]
pub enum Invalid {
    Input,
    TooLarge,
}

fn short_line(text: &str, height: usize) -> bool {
    text.chars().count() <= height && !text.contains(' ')
}

fn add_line(
    columns: &mut Vec<Vec<char>>,
    text: &str,
    height: usize,
    dictionary: &JapaneseDictionary,
    legacy: bool,
) -> Result<()> {
    if short_line(text, height) {
        columns.push(text.chars().collect());
        return Ok(());
    }
    let mut current = Vec::new();
    for word in split_words(text, dictionary)? {
        // Only the original CLI leaves a blank before an overlong first word.
        if (legacy || !current.is_empty()) && current.len() + word.chars().count() > height {
            columns.push(std::mem::take(&mut current));
        }
        current.extend(word.chars());
    }
    columns.push(current);
    Ok(())
}

fn render(columns: &[Vec<char>], limit: usize) -> Option<String> {
    let rows = columns.iter().map(Vec::len).max().unwrap_or(0);
    if rows.checked_mul(columns.len())? > limit {
        return None;
    }
    let mut out = String::new();
    for row in 0..rows {
        for column in columns.iter().rev() {
            out.push(column.get(row).copied().unwrap_or('　'));
            out.push(' ');
        }
        out.push('\n');
    }
    Some(out)
}

#[cfg(not(target_arch = "wasm32"))]
/// Format a single line using the CLI's original padding rules.
///
/// # Errors
/// Returns an error if dictionary loading, tokenization or rendering fails.
pub fn cli_vertical(text: &str, height: usize) -> Result<String> {
    let mut columns = Vec::new();
    if short_line(text, height) {
        columns.push(text.chars().collect());
    } else {
        let path = std::env::current_exe()?.with_extension("dict");
        let dictionary = native::load_file(&path, false)?;
        add_line(&mut columns, text, height, &dictionary, true)?;
    }
    render(&columns, usize::MAX).ok_or_else(|| "Output too large".into())
}

/// Format text for the website, starting a new column at each line break.
///
/// # Errors
/// Returns [`Invalid::Input`] for empty text, an invalid height or a tokenization
/// failure, and [`Invalid::TooLarge`] for input or output beyond [`LIMITS`].
pub fn convert(
    text: &str,
    height: usize,
    dictionary: &JapaneseDictionary,
) -> std::result::Result<String, Invalid> {
    if text.len() > LIMITS.bytes {
        return Err(Invalid::TooLarge);
    }
    if !(1..=LIMITS.height).contains(&height) || text.trim().is_empty() {
        return Err(Invalid::Input);
    }
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    if normalized.chars().count() > LIMITS.characters {
        return Err(Invalid::TooLarge);
    }
    let mut columns = Vec::new();
    for line in normalized.split('\n') {
        add_line(&mut columns, line, height, dictionary, false).map_err(|_| Invalid::Input)?;
    }
    render(&columns, LIMITS.cells).ok_or(Invalid::TooLarge)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checked_padding() {
        let columns = [vec!['犬'], vec![], vec!['東', '京', '都']];
        assert_eq!(render(&columns, 8), None);
        assert_eq!(
            render(&columns, 9).unwrap(),
            "東 　 犬 \n京 　 　 \n都 　 　 \n"
        );
        assert!(render(&columns, 10).is_some());
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn one_break_one_column() {
        let path = std::path::Path::new("target/release/vertical-writing.dict");
        let dict = native::load_file(path, true).unwrap();
        let check = |text, h| convert(text, h, &dict).unwrap();
        assert_eq!(
            check("東京都に行った。", 3),
            "た に 東 \n。 行 京 \n　 っ 都 \n"
        );
        assert_eq!(check("犬\n東京都", 2), "東 犬 \n京 　 \n都 　 \n");
        assert_eq!(check("東京\r\n\r大阪", 4), "大 　 東 \n阪 　 京 \n");
        assert_eq!(check("東京\n大阪", 2), "大 東 \n阪 京 \n");
        assert_eq!(check("\n犬\n", 1), "　 犬 　 \n");
        assert_eq!(check("犬  鳥 猫 ", 8), "犬 \n  \n鳥 \n猫 \n");
    }
}
