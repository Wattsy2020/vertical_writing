use super::{dictionary_config, load_dictionary, JapaneseDictionary, Result, Storage, DICT_SHA256};
use memmap2::MmapOptions;
use sha2::{Digest, Sha256};
use std::{fs, io, path::Path};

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
        // Verify the release artifact in tests without faulting every mapped page.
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
