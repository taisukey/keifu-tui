#!/bin/bash
# Transfer /tmp/keifu-tui-repo.tgz to M1 in 12 KB base64 chunks (Tailscale SSH proxy chokes on bulk pipes).
set -e
SSH=~/workspace/scripts/m1-ssh.sh
B64=$(base64 -w0 /tmp/keifu-tui-repo.tgz)
$SSH 'rm -f ~/keifu-tui-repo.tgz.b64'
first=1
for ((i=0; i<${#B64}; i+=12000)); do
  chunk=${B64:i:12000}
  if [ $first = 1 ]; then op='>'; first=0; else op='>>'; fi
  $SSH "printf %s $chunk $op ~/keifu-tui-repo.tgz.b64"
done
$SSH 'base64 -D -i ~/keifu-tui-repo.tgz.b64 -o ~/keifu-tui-repo.tgz && rm -f ~/keifu-tui-repo.tgz.b64 && md5 -q ~/keifu-tui-repo.tgz'
md5sum /tmp/keifu-tui-repo.tgz
