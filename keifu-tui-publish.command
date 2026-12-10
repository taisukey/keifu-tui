#!/bin/zsh
# keifu-tui 0.1.0 を npm へ公開する（ブラウザ認証が1回入ります）
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
export PATH=$HOME/.nvm/versions/node/v24.12.0/bin:/opt/homebrew/bin:$PATH
cd ~/keifu-tui || exit 1
echo "== npm whoami: $(npm whoami 2>&1)"
echo "== npm publish --access public を実行します。ブラウザが開いたら認証してください"
npm publish --access public
echo "== publish コマンド終了。registry 側を確認します（反映に数分かかることがあります）"
sleep 5
npm view @taisukey/keifu-tui dist-tags 2>&1
echo "== 成功の目印は上の dist-tags に latest: '0.1.0' が出ることです"
echo "このウィンドウは Enter で閉じます"
read -r _
