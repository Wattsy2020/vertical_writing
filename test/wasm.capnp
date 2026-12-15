using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "test", worker = (
      compatibilityDate = "2026-12-08",
      modules = [
        (name = "test.mjs", esModule = embed "wasm.mjs"),
        (name = "loader.mjs", esModule = embed "../worker/wasm.mjs"),
        (name = "converter.wasm", wasm = embed "../target/release/vertical-writing.wasm")
      ],
      bindings = [(name = "DICTIONARY", service = "dictionary")]
    )),
    (name = "dictionary", disk = (path = "target/release"))
  ]
);
