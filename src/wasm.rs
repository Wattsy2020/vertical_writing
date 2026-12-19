//! Single-instance Worker interface. The host fills the final dictionary
//! allocation in chunks, avoiding a second full-size `ArrayBuffer` or Rust copy.
use super::{
    convert, dictionary_config, load_dictionary, Invalid, JapaneseDictionary, Storage, DICT_BYTES,
    DICT_SHA256, LIMITS,
};
use std::cell::RefCell;

#[derive(Default)]
struct Converter {
    pending: Vec<u8>,
    dictionary: Option<JapaneseDictionary>,
    input: Vec<u8>,
    output: String,
}

thread_local! {
    static STATE: RefCell<Converter> = RefCell::default();
}

#[no_mangle]
pub const extern "C" fn dictionary_size() -> usize {
    DICT_BYTES
}

#[no_mangle]
pub extern "C" fn begin_dictionary() -> *mut u8 {
    STATE.with_borrow_mut(|state| {
        if state.dictionary.is_some() {
            return std::ptr::null_mut();
        }
        state.pending.resize(DICT_BYTES, 0);
        state.pending.as_mut_ptr()
    })
}

#[no_mangle]
pub const extern "C" fn expected_sha256() -> *const u8 {
    DICT_SHA256.as_ptr()
}

/// # Safety
/// The host must check the streamed bytes against `expected_sha256` before
/// calling this function. Sudachi trusts the indices in its binary tables.
#[no_mangle]
pub unsafe extern "C" fn finish_dictionary() -> bool {
    STATE.with_borrow_mut(|state| {
        let bytes = std::mem::take(&mut state.pending);
        if bytes.len() != DICT_BYTES {
            return false;
        }
        state.dictionary = dictionary_config()
            .and_then(|cfg| load_dictionary(&cfg, Storage::Owned(bytes)))
            .ok();
        state.dictionary.is_some()
    })
}

#[no_mangle]
pub extern "C" fn input_buffer(len: usize) -> *mut u8 {
    STATE.with_borrow_mut(|state| {
        if len > LIMITS.bytes {
            return std::ptr::null_mut();
        }
        state.input.resize(len, 0);
        state.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn convert_text(height: usize) -> i32 {
    STATE.with_borrow_mut(|state| {
        let Some(dict) = &state.dictionary else {
            return -503;
        };
        let Ok(text) = std::str::from_utf8(&state.input) else {
            return -400;
        };
        match convert(text, height, dict) {
            Ok(output) => {
                state.output = output;
                i32::try_from(state.output.len()).unwrap_or(-413)
            }
            Err(Invalid::Input) => -400,
            Err(Invalid::TooLarge) => -413,
        }
    })
}

#[no_mangle]
pub extern "C" fn output_buffer() -> *const u8 {
    STATE.with_borrow(|state| state.output.as_ptr())
}
