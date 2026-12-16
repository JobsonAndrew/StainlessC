/* StainlessC example: methods declared in a struct.  */

struct Point {
    int x;
    int y;

    int sum(void);
};

int Point::sum(void)
{
    return self->x + self->y;
}

int main(void)
{
    struct Point p = { .x = 2, .y = 5 };
    struct Point *q = &p;
    int a = p.sum();
    int b = q->sum();

    return a + b;
}
