use std::{env, io};
use unicode_properties::{GeneralCategory, UnicodeGeneralCategory};
use vertical_writing::{cli_vertical, Result};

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
    println!("{}", cli_vertical(text, height)?);
    Ok(())
}
