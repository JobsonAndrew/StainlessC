# AVR-GDB 17.2

`avr-gdb.exe` is the AVR-target GDB from the Windows x64 build published in
[ZakKemble/avr-gcc-build v16.1.0-1](https://github.com/ZakKemble/avr-gcc-build/releases/tag/v16.1.0-1).

- GDB version: 17.2
- Archive: `avr-gcc-16.1.0-x64-windows.zip`
- Archive SHA-256: `de4aad501ee42b63d5d262e45470924cd2654f6bc437f0299875efa6b8d8d0fe`
- `avr-gdb.exe` SHA-256: `cdfc3b51857ada559274fb595bee35abe13e823626d645ce4930703547a645c5`
- License: GNU GPLv3 (see `installer/licenses-README.txt` and the GPL-3.0
  text included with the toolchain).

The executable is self-contained (statically linked standard libraries,
GMP, MPFR, Expat) and supports the AVR simulator (`target sim`).

Source: https://sourceware.org/git/binutils-gdb.git (GDB 17.2).
