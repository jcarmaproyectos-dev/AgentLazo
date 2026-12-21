const fs = require("node:fs"),
  path = require("node:path");
const root = "release/win-unpacked";
const files = fs.readdirSync(root, { recursive: true }).sort().reverse();
fs.writeFileSync(
  "release/uninstall-files.nsh",
  files
    .map((f) => {
      if (/[$"\r\n]/.test(f)) throw Error("Ruta inválida");
      return (
        (fs.statSync(path.join(root, f)).isDirectory() ? "RMDir" : "Delete") +
        ' "$INSTDIR\\' +
        f.replaceAll("/", "\\") +
        '"'
      );
    })
    .join("\n"),
);
