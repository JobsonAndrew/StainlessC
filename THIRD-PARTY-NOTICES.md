# StainlessC: сторонние компоненты, лицензии и исходный код

**StainlessC** — независимый форк **GNU Compiler Collection (GCC) 16.2.0** с
AVR-бэкендом и расширениями C-фронтенда (методы структур и атомарные
операторы). StainlessC не является GNU GCC, не поддерживается и не одобряется
проектом GCC или Free Software Foundation. Название **GCC** используется
только для указания на исходный проект и его лицензию. Продукт и сборка
называются **StainlessC** / **StainlessC Toolchain**, а не GCC.

Имена части исполняемых файлов и обёрток (`avr-gcc.exe`, `sclang-gcc.cmd` и
т. п.) сохранены для совместимости с AVR-сборками. Они не означают, что
StainlessC является официальной сборкой GCC. Компилятор StainlessC сообщает
о себе как о StainlessC на базе GCC 16.2.0 и направляет сообщения об ошибках
в трекер StainlessC, а не в GCC.

## Лицензии и сохранённые уведомления

Исходный GCC распространяется под GNU GPLv3+ с GCC Runtime Library Exception.
Изменённые файлы StainlessC остаются под теми же лицензиями, что и
соответствующие файлы GCC; история изменений находится в git-репозитории
StainlessC. Тексты лицензий и уведомления об авторских правах сохранены в
дереве исходников (`COPYING`, `COPYING3`, `COPYING.LIB`, `COPYING3.LIB`,
`COPYING.RUNTIME`) и в установленном тулчейне (`licenses/`).

Остальные компоненты StainlessC Toolchain распространяются под своими
лицензиями:

| Компонент | Лицензия | Исходники |
|---|---|---|
| GCC 16.2.0 (основа StainlessC) | GPLv3+ с GCC Runtime Library Exception | <https://gcc.gnu.org/git/?p=gcc.git>; форк: <https://github.com/JobsonAndrew/StainlessC> |
| GNU Binutils 2.47 | GPLv3+ | <https://www.gnu.org/software/binutils/> |
| AVR-LibC 2.3.2 | BSD-подобная лицензия AVR-LibC | <https://www.nongnu.org/avr-libc/> |
| AVRDUDE 8.3 | GPLv2 | <https://github.com/avrdudes/avrdude> |
| AVR-GDB 17.2 | GPLv3 | <https://sourceware.org/git/binutils-gdb.git> |
| clang-format 23.1.8 (статическая сборка для Windows) и обёртка `sclang-format` | Apache-2.0 с LLVM Exception; исходник обёртки — этот репозиторий | <https://github.com/llvm/llvm-project>; <https://github.com/cpp-linter/clang-tools-static-binaries>; `installer/tools/sclang-format.cpp` |
| MSYS2 runtime | GPLv2+ с исключениями Cygwin/MSYS2 | см. `licenses/MSYS2-runtime-COPYING.txt` в установленном тулчейне |
| GMP, MPFR, MPC, ISL | LGPL/GPL | <https://gmplib.org/>, <https://www.mpfr.org/>, <https://www.multiprecision.org/>, <https://repo.or.cz/isl.git> |
| Расширение VS Code | MIT; часть грамматики основана на vscode-cpp-tools (MIT) | см. `vscode-sclang/NOTICE.md` |

## Соответствующий исходный код

Исходный код этой версии StainlessC доступен в репозитории
<https://github.com/JobsonAndrew/StainlessC>, тег `v0.9.3`. В репозитории
находится полное дерево исходников GCC 16.2.0 с изменениями StainlessC, а
также исходники расширения, установщика, обёрток и примеров.

Если вы получили бинарную сборку StainlessC без сопроводительного исходного
кода, вы можете запросить соответствующий исходный код через
<https://github.com/JobsonAndrew/StainlessC/issues>. Исходный код
предоставляется под GNU GPLv3+ (и совместимыми лицензиями) без взимания платы
за сам исходный код; возможные расходы на носитель и доставку могут быть
взысканы. Предложение действительно в течение трёх лет с даты получения этой
бинарной сборки.

Высокоуровневое описание изменений StainlessC находится в
<https://github.com/JobsonAndrew/StainlessC/blob/v0.9.3/STAINLESSC.md> и
<https://github.com/JobsonAndrew/StainlessC/blob/v0.9.3/STAINLESSC-DIFFERENCES.md>.
Тексты лицензий компонентов и дополнительные сведения приведены в `licenses/`
установленного тулчейна и в `installer/licenses-README.txt` репозитория.
