# Change Log

## 0.4.1

- Highlight `@critical` even when the opening `{` is on the next line
  (the grammar previously required `{` on the same line).

## 0.4.0

- Add multi-file project builds: command **SClang: Build Project**, the
  `sclang.project.json` manifest, a **Project** status bar button and a
  title-bar button.
- Compile all project sources, link them into one ELF, and optionally
  generate HEX; diagnostics from all compile steps go to **Problems**.
- Add the `sclang.projectFile` setting.

## 0.3.0

- Rename the SClang implicit receiver from `this` to `self`.
- In C/C++ files, highlight `self` only as `self->` so ordinary C
  identifiers named `self` are not affected.

## 0.2.0

- Highlight SClang atomic operators `:=`, `@=`, `@op=`, prefix `@`, and
  `@critical` in SClang, C, and C++ files.

## 0.1.1

- Fix `this` highlighting inside SClang function bodies by applying the
  SClang injection rules to the SClang grammar itself as well.

## 0.1.0

- Add SClang language mode for `.scl` and `.sclang` files.
- Add SClang highlighting to C and C++ files via grammar injection.
- Add one-click AVR build (`ELF` and `HEX`), MCU selection, diagnostics,
  status bar controls, and build output cleanup.
