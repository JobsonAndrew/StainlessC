/* StainlessC example: a method that mutates the object.  */

struct Counter {
    int value;

    int add(int delta);
};

int Counter::add(int delta)
{
    self->value += delta;
    return self->value;
}

int main(void)
{
    struct Counter counter = { .value = 10 };
    struct Counter *ptr = &counter;

    int a = counter.add(5);
    int b = ptr->add(7);

    return a + b;
}
