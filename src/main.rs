use memmap2::MmapOptions;
use std::{env, error::Error, fs::File, io};
use sudachi::{
    analysis::{stateful_tokenizer::StatefulTokenizer, Mode},
    config::Config,
    dic::{
        dictionary::JapaneseDictionary,
        storage::{Storage, SudachiDicData},
        subset::InfoSubset,
    },
};
use unicode_properties::{GeneralCategory, UnicodeGeneralCategory};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn load_dictionary() -> Result<JapaneseDictionary> {
    let path = env::current_exe()?.with_extension("dict");
    let file = File::open(path)
        .map_err(|e| format!("Run build_native.py to prepare the dictionary ({e})"))?;
    if file.metadata()?.len() != 217_466_039 + 2 {
        return Err("Unexpected dictionary size. Run build_native.py again.".into());
    }
    // SAFETY: The trusted dictionary is read-only. The build replaces it
    // atomically, never overwriting a live mapping. Skip the alignment prefix.
    let mapping = unsafe { MmapOptions::new().offset(2).map(&file)? };
    let storage = SudachiDicData::new(Storage::File(mapping));
    Ok(JapaneseDictionary::from_cfg_storage_with_embedded_chardef(
        &Config::new_embedded()?,
        storage,
    )?)
}

fn split_words(text: &str) -> Result<Vec<&str>> {
    // Use Mode::B for coarse splitting, so we can split larger entities up if needed
    // an example:
    // A — Fine	    国家 / 公務 / 員	外国 / 人 / 参政 / 権
    // B — Medium	国家 / 公務員	外国人 / 参政権
    // C — Coarse	国家公務員
    let mut tokenizer = StatefulTokenizer::new(load_dictionary()?, Mode::B);

    // Both fields are used by Sudachi's numeric joiner.
    tokenizer.set_subset(InfoSubset::POS_ID | InfoSubset::NORMALIZED_FORM);
    tokenizer.reset().push_str(text);
    tokenizer.do_tokenize()?;
    let tokens = tokenizer.into_morpheme_list()?;

    let mut words = Vec::with_capacity(tokens.len());
    let mut gap_start = None;
    for token in tokens.iter() {
        let start = token.begin();
        let word = &text[start..token.end()];
        if word.is_empty() {
            continue;
        }
        // Match Python str.isspace(), including the ASCII separators.
        if word
            .chars()
            .all(|c| c.is_whitespace() || ('\x1c'..='\x1f').contains(&c))
        {
            // spaCy consumes a single space after a word as trailing whitespace.
            gap_start.get_or_insert(start + usize::from(start > 0 && word == " "));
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

fn vertical(text: &str, height: usize) -> Result<String> {
    let mut out = String::new();
    if text.chars().count() <= height && !text.contains(' ') {
        for c in text.chars() {
            out.push(c);
            out.push_str(" \n");
        }
        return Ok(out);
    }

    let mut columns = vec![Vec::new()];
    for word in split_words(text)? {
        if columns.last().unwrap().len() + word.chars().count() > height {
            columns.push(Vec::new());
        }
        columns.last_mut().unwrap().extend(word.chars());
    }
    let rows = columns.iter().map(Vec::len).max().unwrap();
    for row in 0..rows {
        for column in columns.iter().rev() {
            out.push(column.get(row).copied().unwrap_or('　'));
            out.push(' ');
        }
        out.push('\n');
    }
    Ok(out)
}

fn parse_height(arg: &str) -> Option<usize> {
    // Like Python's isdecimal(), accept full-width and other decimal digits.
    // Unicode encodes decimal sets in consecutive groups of ten.
    let decimal = |c: char| c.general_category() == GeneralCategory::DecimalNumber;
    let mut height = 0usize;
    for c in arg.chars() {
        if !decimal(c) {
            return None;
        }
        let digit = (0..c as u32)
            .rev()
            .map_while(char::from_u32)
            .take_while(|&d| decimal(d))
            .count()
            % 10;
        height = height.saturating_mul(10).saturating_add(digit);
    }
    (height > 0).then_some(height)
}

fn main() -> Result<()> {
    let height = env::args()
        .nth(1)
        .as_deref()
        .and_then(parse_height)
        .unwrap_or(8);
    let mut line = String::new();
    if io::stdin().read_line(&mut line)? == 0 {
        return Err("Expected one line of input".into());
    }
    let text = line.split(['\r', '\n']).next().unwrap();
    println!("{}", vertical(text, height)?);
    Ok(())
}
