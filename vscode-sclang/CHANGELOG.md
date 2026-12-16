# Change Log

## 0.8.0

- Add **SClang: Create New Project** command. It asks for a parent folder and
  project name, then creates `sclang.project.json`, `src/main.scl`, `README.md`
  and `.gitignore`. The new project uses the current `sclang.mcu` setting.
- The generated project is ready for **Build Project**, **Build and Flash** and
  **Build Debug File**.

## 0.7.0

- The SClang toolchain installer 0.7.0 now bundles AVR-GDB 17.2, so
  debugging works on a clean Windows PC without Atmel Studio or Microchip XC8.
- The debug configuration provider now resolves `avr-gdb.exe` from the
  configured `sclang.toolchainPath` when `sclang.gdbPath` is empty.
- Update the debugging documentation for the bundled GDB and the new
  installer version.

## 0.6.0

- Add **SClang: Build and Flash** and **SClang: Flash HEX** commands backed
  by AVRDUDE. The SClang toolchain installer 0.6.0 bundles AVRDUDE 8.3.
- Add programmer selection on first use (USBasp, Arduino as ISP, AVRISP mkII,
  STK500v2, USBtinyISP, Bus Pirate, Atmel-ICE and custom AVRDUDE ids), optional
  serial port and baud rate settings, and an MCU-to-AVRDUDE part mapping.
- Add **SClang: Select Programmer**, a **Flash** status bar button, and
  title/context menu actions.
- Add the `sclang.programmer`, `sclang.programmerPort`, `sclang.baudRate`,
  `sclang.avrdudePath`, `sclang.avrdudePart`, and `sclang.avrdudeExtraArgs`
  settings.
- Always generate a fresh HEX for **Build and Flash**, even when
  `sclang.generateHex` is disabled. A failed build never flashes a stale HEX.

## 0.5.0

- Add the bundled SClang language server (LSP): diagnostics via real
  `avr-gcc -fsyntax-only`, completion for struct fields/methods and globals,
  hover, go-to-definition, document symbols, and workspace symbols.
- Add the **SClang: Build Debug File** command with `-O0 -g -gdwarf-4` for
  single-file and manifest-based projects (`<name>-debug.elf`).
- Add AVR-GDB debugging via DAP: launch configuration type `sclang`,
  simulator and remote targets, breakpoints, stepping, stack frames, locals,
  and expression evaluation. The debug adapter is bundled with the extension.
- Add the `sclang.gdbPath` setting and automatic AVR-GDB detection (Atmel
  Studio, Microchip XC8, `C:\sclang-toolchain\bin`, `PATH`).
- Bundle the extension and the language/debug servers with esbuild; the VSIX
  no longer ships runtime `node_modules`.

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
