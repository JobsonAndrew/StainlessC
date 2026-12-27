# StainlessC

**StainlessC** — экспериментальный язык для микроконтроллеров AVR8, развивающий
C23. Кодовое имя проекта — **StainlessClang**. Технические идентификаторы
сохранены для совместимости: ID расширения `sclang.sclang`, настройки
`sclang.*`, флаг `-fsclang`, расширения `.scl`/`.sclang`, манифест
`sclang.project.json`, каталог `C:\sclang-toolchain`.

Этот репозиторий — форк исходников **GCC 16.2.0** с AVR-бэкендом и
расширениями StainlessC фронтенда C. StainlessC не является GNU GCC и не
поддерживается проектом GCC; сведения о лицензиях и исходниках находятся в
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

StainlessC — это C23 с двумя расширениями:

- **методы структур** — прототип метода объявляется в `struct`, определение
  пишется с квалификацией `Struct::method`, внутри доступен скрытый указатель
  `self`;
- **атомарные (блокирующие) операторы** — `:=`, `@`, `@=`, `@op=`, `@critical`
  для атомарного доступа к памяти с сохранением/восстановлением `SREG` на AVR8.

StainlessC вдохновлён языком **Cg** (C for Graphics) от **NVIDIA**. Отдельная
цель проекта — изящно решить особенности AVR8: 16- и 32-битные обращения на
8-битном ядре выполняются несколькими инструкциями, а ISR может прервать их
между инструкциями. Поэтому в язык введены блокирующие операторы: они делают
критический участок явным, а компилятор сам сохраняет и восстанавливает `SREG`
и маскирует прерывания на время атомарной части.

Задержки критических блоков можно измерить в расширении VS Code: команда
**StainlessC: Blocking Report** находит сгенерированные участки атомарных
операторов и `@critical` и показывает минимальную и максимальную задержку
прерываний в тактах и времени.

Если не использовать новые конструкции, программа компилируется как обычный
C23.

## Основной демонстрационный пример: система программных таймеров

Главный пример проекта — один самодостаточный файл
[sclang-examples/system_timer.sclang](sclang-examples/system_timer.sclang).
Он совмещает все расширения StainlessC с практической задачей — небольшой
системой программных таймеров на прерывании переполнения Timer0. Каждый шаг
поясняется комментариями в самом файле.

### Что происходит

- Timer0 работает в обычном режиме с делителем `clk/1024`. При 16 МГц он
  переполняется каждые `256 * 1024 / 16 000 000 = 16.384 мс`; одно
  переполнение — один тик системы.
- Обработчик `ISR(TIMER0_OVF_vect)` вызывает метод `Systemtimers_t::tick()`.
  Тот увеличивает счётчик переполнений и для каждого включённого таймера
  уменьшает `counter`. Когда `counter` доходит до нуля, таймер выставляет
  флаг события: периодический таймер перезагружает `counter` из `top`, а
  одноразовый — выключается.
- `Timer[0]` — периодический, 25 тиков: переключает светодиод на `PB5`
  примерно каждые 0.41 с. Он запускается замороженным.
- `Timer[1]` — одноразовый, 150 тиков: через ~2.46 с зажигает светодиод на
  `PB4` и размораживает `Timer[0]`, после чего `PB5` начинает мигать.
- Приложение опрашивает события через `STimer_t::get()`. Метод атомарно
  возвращает флаг и сбрасывает его, поэтому каждое событие обрабатывается
  ровно один раз.

Подключите светодиоды к `PB5` и `PB4` (активный высокий уровень). Времена
указаны для `F_CPU = 16 МГц`; при другой частоте они пропорционально меняются.

### Ключевой фрагмент

```c
uint8_t STimer_t::get(void)
{
    @critical {
        if (@self->flag) {
            self->flag := 0;
            return 1;
        }
        return 0;
    }
}

/* ... остальные методы STimer_t ... */

void Systemtimers_t::tick(void)
{
    self->ticks @+= 1;

    for (uint8_t i = 0; i < SYSTEM_TIMERS_SIZE; i++) {
        STimer_t *timer = &self->Timer[i];

        if (!timer->enabled) {
            continue;
        }

        if (timer->counter) {
            timer->counter @-= 1;
        }

        if (timer->counter == 0) {
            timer->flag := 1;
            if (timer->once) {
                timer->enabled := 0;
            } else {
                timer->counter := timer->top;
            }
        }
    }
}

static Systemtimers_t timers;

ISR(TIMER0_OVF_vect)
{
    timers.tick();
}

int main(void)
{
    DDRB |= _BV(PB5) | _BV(PB4);
    PORTB &= (uint8_t)~(_BV(PB5) | _BV(PB4));

    timers.begin();

    timers.Timer[0].set(25);
    timers.Timer[0].periodic();
    timers.Timer[0].start();
    timers.Timer[0].freeze();

    timers.Timer[1].set(150);
    timers.Timer[1].oneshot();
    timers.Timer[1].start();

    for (;;) {
        if (timers.Timer[1].get()) {
            PORTB @|= _BV(PB4);
            timers.Timer[0].unfreeze();
        }

        if (timers.Timer[0].get()) {
            PORTB @^= _BV(PB5);
        }
    }
}
```

Полный код с подробными комментариями — в
[sclang-examples/system_timer.sclang](sclang-examples/system_timer.sclang).
Версия с комментариями на русском языке —
[sclang-examples/system_timer_ru.sclang](sclang-examples/system_timer_ru.sclang).
Сборка:

```powershell
C:\sclang-toolchain\bin\sclang-gcc.cmd -mmcu=atmega328pb -Os sclang-examples\system_timer.sclang -o system_timer.elf
C:\sclang-toolchain\bin\sclang-objcopy.cmd -O ihex system_timer.elf system_timer.hex
```

## Документация

- [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) — лицензии компонентов,
  исходный код и предложение исходников.
- [STAINLESSC.md](STAINLESSC.md) — полное описание языка, методов структур,
  атомарных операторов и текущих ограничений реализации.
- [STAINLESSC-DIFFERENCES.md](STAINLESSC-DIFFERENCES.md) — краткая сводка отличий от
  обычного C, примеры и команды сборки.
- [STAINLESSC-PROMPT.md](STAINLESSC-PROMPT.md) — готовый промпт для перевода
  существующего C-кода на StainlessC.
- [sclang-examples/system_timer.sclang](sclang-examples/system_timer.sclang) —
  **основной демонстрационный пример**: система программных таймеров на Timer0,
  все расширения StainlessC и подробные комментарии в одном файле.
- [sclang-examples/](sclang-examples/) — остальные примеры программ.
- [sclang-tests/](sclang-tests/) — тесты атомарных операторов и методов.
- [vscode-sclang/README.md](vscode-sclang/README.md) — расширение VS Code:
  подсветка StainlessC, языковой сервер (LSP), создание нового и пустого
  проекта, сборка одиночных файлов и проектов по `sclang.project.json`
  (ELF/HEX/BIN), пересборка, очистка, отчёт о блокирующих участках, прошивка
  через AVRDUDE, отладка через AVR-GDB и форматирование исходников.

## Состав репозитория

- `gcc/` — исходники форка GCC 16.2.0: C-фронтенд с расширениями StainlessC,
  AVR-бэкенд и остальные компоненты;
- `sclang-examples/`, `sclang-tests/` — примеры и тесты языка;
- `vscode-sclang/` — исходники расширения VS Code (версия 0.9.6; LSP,
  BIN/HEX/LSS, прошивка через AVRDUDE, отладка через AVR-GDB,
  форматирование, отчёт о блокирующих участках);
- `installer/` — скрипты сборки установщика StainlessC Toolchain для Windows.

## Установщик Windows

В `installer/` находится проект сборки установщика (Inno Setup) для
AVR8-тулчейна **StainlessC Toolchain**: компилятор StainlessC на базе
GCC 16.2.0 + Binutils 2.47 + AVR-LibC 2.3.2 + AVRDUDE 8.3 + AVR-GDB 17.2 +
clang-format 23.1.8.
Установщик кладёт runtime DLL MSYS2 внутрь тулчейна, убирает
отладочную информацию из исполняемых файлов и AVR-архивов (включая DWARF5 из
`libgcc.a`, который не понимает старый AVR-GDB 7.8), по желанию добавляет
`bin` в `PATH`, создаёт ярлыки в меню «Пуск» и умеет удаляться штатным
способом.

Готовый установщик лежит в репозитории:
[installer/dist/StainlessC-Toolchain-0.9.6-setup.exe](installer/dist/StainlessC-Toolchain-0.9.6-setup.exe).
Рядом находится файл с SHA-256. При пересборке скрипт обновляет установщик
в `installer/dist/`. Установщик кладёт тексты лицензий и
`THIRD-PARTY-NOTICES.md` в `<установка>\licenses`.

В установщик 0.9.6 встроен VSIX расширения VS Code версии 0.9.6; на странице
дополнительных задач есть галочка
**«Установить расширение StainlessC для VS Code»**. Если она отмечена и найден
`code.cmd`, расширение ставится автоматически. Тот же VSIX лежит в репозитории:
[vscode-sclang/StainlessC-0.9.6.vsix](vscode-sclang/StainlessC-0.9.6.vsix).

Для прошивки используется встроенный в тулчейн AVRDUDE 8.3
(`C:\sclang-toolchain\bin\avrdude.exe`); расширение умеет собирать свежий HEX
и прошивать контроллер командами **Build and Flash** / **Flash HEX**.
Для отладки в тулчейн входит AVR-GDB 17.2 (`C:\sclang-toolchain\bin\avr-gdb.exe`);
расширение также может использовать внешний GDB из Atmel Studio, Microchip
XC8 или `PATH`; путь можно задать в `sclang.gdbPath`. Для форматирования
исходников в тулчейн включён `sclang-format` (обёртка над статическим
clang-format 23.1.8).

Подробности и команды сборки — в
[installer/README.md](installer/README.md).

## Сборка компилятора

StainlessC — форк дерева GCC 16.2.0; инструкции по сборке компилятора
находятся в `INSTALL/` и `gcc/doc/install.texi`. По умолчанию configure
помечает сборку как StainlessC и направляет сообщения об ошибках в трекер
StainlessC. Расширения включены по умолчанию (`-fsclang`), отключаются опцией
`-fno-sclang`.

Для сборки программ под AVR используется AVR-тулчейн на базе StainlessC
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

StainlessC — независимый форк GCC 16.2.0; он не является GNU GCC. Исходный
код форка находится в этом репозитории. Полный список компонентов, лицензий
и предложение исходников — в [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

GCC распространяется под GNU GPLv3 и совместимыми лицензиями; см. файлы
`COPYING*` в корне. AVRDUDE 8.3 распространяется под GNU GPLv2 — см.
`installer/licenses-README.txt` и файл `COPYING` в корне. AVR-GDB 17.2
распространяется под GNU GPLv3 — см. `installer/licenses-README.txt` и
`installer/vendor/gdb/README.md`. clang-format 23.1.8 распространяется под
Apache-2.0 с LLVM Exception — см. `installer/vendor/sclang-format/README.md`.
Расширение VS Code распространяется под MIT — см. `vscode-sclang/LICENSE`.
