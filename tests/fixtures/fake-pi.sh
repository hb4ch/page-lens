#!/bin/sh
if [ "$1" = "--offline" ] && [ "$2" = "--list-models" ]; then
  printf 'provider     model             context  max-out  thinking  images\n'
  printf 'test         fake-model        128K     8K       no        no\n'
  exit 0
fi
if [ "$1" = "auth" ] && [ "$2" = "check" ]; then
  printf '{"ready":true}\n'
  exit 0
fi
printf '第一段回复。\n'
sleep 0.05
printf '第二段回复。\n'
exit 0
