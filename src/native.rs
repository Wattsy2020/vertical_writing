use super::{dictionary_config, load_dictionary, JapaneseDictionary, Result, Storage, DICT_SHA256};
use memmap2::MmapOptions;
use sha2::{Digest, Sha256};
use std::{env, fs, io, path::Path};

pub fn server_dictionary() -> Result<JapaneseDictionary> {
    let path = env::current_exe()?.with_file_name("vertical-writing.dict");
    load_file(&path, true)
}

pub(super) fn load_file(path: &Path, verify: bool) -> Result<JapaneseDictionary> {
    let mut file = fs::File::open(path)
        .map_err(|e| format!("Run build_native.py to prepare the dictionary ({e})"))?;
    let rules = path.with_extension("unk").canonicalize()?;
    let mut config = dictionary_config()?;
    config.oov_provider_plugins[0]["unkDef"] = rules.to_str().ok_or("Invalid rules path")?.into();
    if format!("{:x}", Sha256::digest(fs::read(&rules)?))
        != "34e79d8b1a7b662351dffb5282d799687f86395e5056bed358c64ebba27f7ee7"
    {
        return Err("Unexpected unknown-word rules checksum".into());
    }
    if verify {
        // Hash through a bounded buffer so verification doesn't fault every
        // dictionary page into the server's resident set at startup.
        let mut hash = Sha256::new();
        io::copy(&mut file, &mut hash)?;
        if format!("{:x}", hash.finalize()) != DICT_SHA256 {
            return Err("Unexpected dictionary checksum".into());
        }
    }
    // SAFETY: build_native.py atomically replaces the trusted, immutable file.
    let mapping = unsafe { MmapOptions::new().map(&file)? };
    load_dictionary(config, Storage::File(mapping))
}
