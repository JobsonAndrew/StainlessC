int self (void)
{
  return 5;
}

struct Box {
  int x;
  int f (void);
};

int Box::f (void)
{
  return self ();
}
