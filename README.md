# StainlessC

**StainlessC** — экспериментальный язык для микроконтроллеров AVR8, развивающий
C23. Кодовое имя проекта — **StainlessClang**. Технические идентификаторы
сохранены для совместимости: ID расширения `sclang.sclang`, настройки
`sclang.*`, флаг `-fsclang`, расширения `.scl`/`.sclang`, манифест
`sclang.project.json`, каталог `C:\sclang-toolchain` и URL репозитория.

Этот репозиторий — снапшот исходников **GCC 16.2.0** с AVR-бэкендом и
расширениями StainlessC фронтенда C.

StainlessC — это C23 с двумя расширениями:

- **методы структур** — прототип метода объявляется в `struct`, определение
  пишется с квалификацией `Struct::method`, внутри доступен скрытый указатель
  `self`;
- **атомарные операторы** — `:=`, `@`, `@=`, `@op=`, `@critical` для
  атомарного доступа к памяти с сохранением/восстановлением `SREG` на AVR8.

Если не использовать новые конструкции, программа компилируется как обычный
C23.

## Пример

```c
#include <avr/io.h>
#include <avr/interrupt.h>
#include <stdint.h>

struct Point {
    int x;
    int y;

    int sum(void);
    void bump(int delta);
};

int Point::sum(void)
{
    return self->x + self->y;
}

void Point::bump(int delta)
{
    self->x += delta;
}

volatile uint16_t ticks;

ISR(TIMER0_COMPA_vect)
{
    ticks @+= 1;
}

int main(void)
{
    struct Point p = { .x = 2, .y = 5 };
    p.bump(3);

    @critical {
        PORTB ^= _BV(PB0);
    }

    return p.sum();
}
```

## Документация

- [STAINLESSC.md](STAINLESSC.md) — полное описание языка, методов структур,
  атомарных операторов и текущих ограничений реализации.
- [STAINLESSC-DIFFERENCES.md](STAINLESSC-DIFFERENCES.md) — краткая сводка отличий от
  обычного C, примеры и команды сборки.
- [sclang-examples/](sclang-examples/) — примеры программ.
- [sclang-tests/](sclang-tests/) — тесты атомарных операторов и методов.
- [vscode-sclang/README.md](vscode-sclang/README.md) — расширение VS Code:
  подсветка StainlessC, языковой сервер (LSP), создание нового проекта,
  сборка одиночных файлов и проектов по `sclang.project.json`, прошивка через
  AVRDUDE и отладка через AVR-GDB.

## Состав репозитория

- `gcc/` — фронтенд C с StainlessC-расширениями, AVR-бэкенд и остальные части
  GCC 16.2.0;
- `sclang-examples/`, `sclang-tests/` — примеры и тесты языка;
- `vscode-sclang/` — исходники расширения VS Code (версия 0.9.0; LSP,
  прошивка через AVRDUDE и отладка через AVR-GDB);
- `installer/` — скрипты сборки установщика StainlessC Toolchain для Windows.

## Установщик Windows

В `installer/` находится проект сборки установщика (Inno Setup) для
AVR8-тулчейна: GCC 16.2.0 + Binutils 2.47 + AVR-LibC 2.3.2 + AVRDUDE 8.3 +
AVR-GDB 17.2. Установщик кладёт runtime DLL MSYS2 внутрь тулчейна, убирает
отладочную информацию из исполняемых файлов и AVR-архивов (включая DWARF5 из
`libgcc.a`, который не понимает старый AVR-GDB 7.8), по желанию добавляет
`bin` в `PATH`, создаёт ярлыки в меню «Пуск» и умеет удаляться штатным
способом.

Готовый установщик лежит в репозитории:
[installer/dist/StainlessC-Toolchain-0.9.0-setup.exe](installer/dist/StainlessC-Toolchain-0.9.0-setup.exe).
Рядом находится файл с SHA-256. При пересборке скрипт обновляет установщик
в `installer/dist/`.

В установщик встроен VSIX расширения VS Code; на странице дополнительных
задач есть галочка **«Установить расширение StainlessC для VS Code»**. Если она
отмечена и найден `code.cmd`, расширение ставится автоматически. Тот же VSIX
лежит в репозитории: [vscode-sclang/StainlessC-0.9.0.vsix](vscode-sclang/StainlessC-0.9.0.vsix).

Для прошивки используется встроенный в тулчейн AVRDUDE 8.3
(`C:\sclang-toolchain\bin\avrdude.exe`); расширение умеет собирать свежий HEX
и прошивать контроллер командами **Build and Flash** / **Flash HEX**.
Для отладки в тулчейн входит AVR-GDB 17.2 (`C:\sclang-toolchain\bin\avr-gdb.exe`);
расширение также может использовать внешний GDB из Atmel Studio, Microchip
XC8 или `PATH`; путь можно задать в `sclang.gdbPath`.

Подробности и команды сборки — в
[installer/README.md](installer/README.md).

## Сборка компилятора

Репозиторий — снапшот дерева GCC 16.2.0; инструкции по сборке GCC находятся
в `INSTALL/` и `gcc/doc/install.texi`. StainlessC-расширения включены по
умолчанию (`-fsclang`), отключаются опцией `-fno-sclang`.

Для сборки программ под AVR используется AVR-тулчейн на базе этого GCC
(поддерживаются AVR8-устройства, включая ATmega328P и ATmega328PB). Пример:

```powershell
C:\sclang-toolchain\bin\sclang-gcc.cmd -mmcu=atmega328pb -Os app.scl -o app.elf
C:\sclang-toolchain\bin\sclang-objcopy.cmd -O ihex app.elf app.hex
```

Готовый Windows-тулчейн распространяется установщиком (см. раздел выше);
приведённая команда показывает, как им пользоваться.

## История

История репозитория начинается с импорта релизного дерева GCC 16.2.0
(`releases/gcc-16.2.0`), поверх которого идут коммиты StainlessC. Полная
история GCC-зеркала в этот репозиторий не переносилась.

## Лицензия

GCC распространяется под GNU GPLv3 и совместимыми лицензиями; см. файлы
`COPYING*` в корне. AVRDUDE 8.3 распространяется под GNU GPLv2 — см.
`installer/licenses-README.txt` и файл `COPYING` в корне. AVR-GDB 17.2
распространяется под GNU GPLv3 — см. `installer/licenses-README.txt` и
`installer/vendor/gdb/README.md`. Расширение VS Code распространяется под
MIT — см. `vscode-sclang/LICENSE`.
