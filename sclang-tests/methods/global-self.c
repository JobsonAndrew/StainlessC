int self = 42;

int get_global_self (void)
{
  return self;
}

int main (void)
{
  return get_global_self ();
}
