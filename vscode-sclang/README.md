# SClang для VS Code

Расширение для языка **SClang (StainlessClang)**: подсветка кода и сборка
программ под AVR8-микроконтроллеры прямо из редактора.

## Возможности

- Языковой режим **SClang** для файлов `.scl` и `.sclang`. В нём доступны
  стандартная C-подсветка, контекстный указатель `self`, объявления/вызовы
  методов вида `Point::sum(...)` и атомарные операторы `:=`, `@`, `@=`,
  `@op=` и `@critical`.
- Дополнительная подсветка SClang-конструкций (`self->`, `Type::method`,
  `:=`, `@=`, `@op=`, `@`, `@critical`) в обычных файлах `.c` и `.cpp` без
  смены языкового режима. В C/C++-файлах `self` подсвечивается только как
  `self->`, чтобы не затрагивать обычные идентификаторы `self`.
- Команда **SClang: Build Active File**:
  - компилирует текущий `.c`/`.scl`/`.sclang` файл;
  - собирает `.elf` и (по умолчанию) `.hex`;
  - показывает ошибки и предупреждения GCC в панели **Problems**;
  - пишет вывод сборки в канал **SClang**.
- Команда **SClang: Build Project** для многопроектной сборки:
  - читает манифест `sclang.project.json`;
  - компилирует все исходники из манифеста и линкует их в один `.elf`;
  - по умолчанию создаёт `.hex`;
  - ошибки компиляции всех файлов попадают в **Problems**.
- Выбор микроконтроллера из списка всех AVR8-устройств, поддерживаемых
  компилятором. По умолчанию выбран `atmega328pb`.
- Кнопки в строке состояния: текущий МК, **Build** и **Project** (последняя
  появляется, когда найден `sclang.project.json`).
- Быстрый запуск сборки одиночного файла: `Ctrl+Alt+B`, кнопка `▶` в
  заголовке файла `.scl`, контекстное меню проводника или палитра команд.
- Быстрый запуск сборки проекта: `Ctrl+Alt+Shift+B`, кнопка `$(rocket)` в
  заголовке редактора, кнопка **Project** в строке состояния или палитра
  команд.
- Команда **SClang: Clean Build Output** удаляет `.elf`/`.hex` текущего файла.

## Требования

- VS Code 1.85 или новее.
- Собранный SClang AVR8-тулчейн. По умолчанию расширение ищет его в
  `C:\sclang-toolchain`:
  - компилятор: `C:\sclang-toolchain\bin\avr-gcc.exe`;
  - `avr-objcopy.exe` там же.
- На Windows для работы тулчейна используется runtime MSYS2
  (`C:\msys64\usr\bin`). Путь можно изменить в настройке
  `sclang.msys2BinPath`.

## Установка

Установить собранный `.vsix`:

```powershell
code --install-extension C:\avrgc\vscode-sclang\sclang-0.4.1.vsix
```

Либо открыть VS Code → Extensions → `...` → **Install from VSIX...**.

## Сборка одиночного файла

1. Откройте файл `.scl`, `.sclang` или `.c`.
2. Нажмите `Ctrl+Alt+B`, кнопку `▶` в строке состояния или выполните команду
   **SClang: Build Active File**.
3. Результат появится в каталоге `build` рядом с исходником:
   - `имя.elf`;
   - `имя.hex` (если включена настройка `sclang.generateHex`).

Например, для `blink328pb.scl` с МК `atmega328pb` появятся
`build/blink328pb.elf` и `build/blink328pb.hex`.

Расширение передаёт компилятору опцию `-x c`, поэтому файлы `.scl` и
`.sclang` компилируются как C без дополнительных настроек. Компилятор SClang
также распознаёт эти расширения напрямую.

## Сборка проекта

Для проекта из нескольких файлов (например, прошивки с `main.scl` и
модулями) положите в корень проекта манифест `sclang.project.json`:

```json
{
  "name": "msphoenix",
  "mcu": "atmega328pb",
  "sources": [
    "msphoenix/*.scl"
  ],
  "includeDirectories": [
    "msphoenix"
  ],
  "compilerFlags": [
    "-std=gnu23",
    "-funsigned-char",
    "-funsigned-bitfields",
    "-fpack-struct",
    "-fshort-enums",
    "-fno-strict-aliasing",
    "-DNDEBUG",
    "-ffunction-sections",
    "-fdata-sections"
  ],
  "linkerFlags": [
    "-mrelax",
    "-Wl,--gc-sections"
  ],
  "outputDirectory": "build",
  "outputName": "msphoenix",
  "generateHex": true
}
```

Затем откройте любой файл проекта и выполните **SClang: Build Project**
(`Ctrl+Alt+Shift+B`, кнопка `$(rocket)` в заголовке, кнопка **Project** в
строке состояния или палитра команд). Расширение:

1. найдёт `sclang.project.json`, поднимаясь от открытого файла (или от
   корня workspace) вверх;
2. развернёт шаблоны `sources` относительно каталога манифеста;
3. скомпилирует каждый исходник в `<outputDirectory>/obj/...` с флагами
   `compilerFlags`;
4. слинкует объектные файлы с флагами `linkerFlags` в
   `<outputDirectory>/<outputName>.elf`;
5. при `generateHex` создаст `<outputName>.hex`.

### Поля манифеста

| Поле | Обязательное | Описание |
|---|---|---|
| `sources` | да | Массив шаблонов исходников относительно каталога манифеста. Поддерживаются `*`, `?` и `**`. Каждый шаблон должен совпасть хотя бы с одним файлом. |
| `name` | нет | Имя проекта для сообщений. По умолчанию — имя каталога манифеста. |
| `mcu` | нет | МК для `-mmcu=`. Если не задан, берётся настройка `sclang.mcu`. |
| `optimization` | нет | Флаг оптимизации. Если не задан, берётся настройка `sclang.optimization`. |
| `includeDirectories` | нет | Каталоги для `-I` относительно каталога манифеста. |
| `compilerFlags` | нет | Дополнительные флаги компиляции (передаются после настроечных). |
| `linkerFlags` | нет | Флаги компоновки (`-mrelax`, `-Wl,--gc-sections`, ...). |
| `outputDirectory` | нет | Каталог результатов. Если не задан, берётся настройка `sclang.outputDirectory`. |
| `outputName` | нет | Имя итогового `.elf`/`.hex` без расширения. По умолчанию — `name`. |
| `generateHex` | нет | Создавать ли HEX. Если не задан, берётся настройка `sclang.generateHex`. |

Пути `sources`, `includeDirectories` и `outputDirectory` считаются от
каталога манифеста; для `outputDirectory` также поддерживаются
`${workspaceFolder}` и `${fileDirname}`.

## Настройки

| Настройка | По умолчанию | Описание |
|---|---|---|
| `sclang.toolchainPath` | `C:\sclang-toolchain` | Корень SClang AVR-тулчейна. |
| `sclang.msys2BinPath` | `C:\msys64\usr\bin` | Каталог DLL/runtime MSYS2 для Windows. |
| `sclang.mcu` | `atmega328pb` | Микроконтроллер для `-mmcu=`. |
| `sclang.optimization` | `-Os` | Уровень оптимизации. |
| `sclang.extraCompilerFlags` | `[]` | Дополнительные флаги, например `-DF_CPU=16000000UL`. |
| `sclang.outputDirectory` | `build` | Каталог результатов. Относительный путь считается от каталога исходника (или каталога манифеста для проекта); поддерживаются `${workspaceFolder}` и `${fileDirname}`. |
| `sclang.generateHex` | `true` | Создавать ли Intel HEX вместе с ELF. |
| `sclang.projectFile` | `sclang.project.json` | Имя манифеста многопроектной сборки. |

## Заголовки AVR

Заголовки AVR-LibC находятся в `C:\sclang-toolchain\avr\include`. При сборке
с `-mmcu=atmega328pb` доступны `#include <avr/io.h>`, `PORTE`, `USART1` и
другие 328PB-специфичные определения; для ATmega328PB установлены
`crtatmega328pb.o` и `libatmega328pb.a`.

## Ограничения

- **Build Active File** рассчитан на одиночный исходный файл (скетч).
  Для многопроектной сборки используйте **Build Project** и
  `sclang.project.json`.
- Расширение не прошивает МК и не содержит встроенного симулятора.
- Языковой режим SClang не заменяет IntelliSense C/C++; он отвечает за
  подсветку и сборку.
- Для файлов `.c` и `.h` используется стандартный C/C++-режим с
  дополнительной SClang-подсветкой.

## Лицензия

MIT. В расширении используется модифицированная C-грамматика из встроенного
расширения `cpp` Visual Studio Code; подробности в файле `NOTICE.md`.
