/* StainlessC example: ATmega328PB-only PORTE, using AVR-LibC headers.  */

#include <avr/io.h>

#ifndef __AVR_ATmega328PB__
#error "Compile this example with -mmcu=atmega328pb"
#endif

int main(void)
{
    DDRE = 0x0F;

    for (;;)
        PORTE ^= 0x0F;
}
