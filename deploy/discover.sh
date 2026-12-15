#!/bin/bash
# READ-ONLY. Run on the server; prints what the deploy kit needs to know. Changes nothing.
echo "== host";  hostname; . /etc/os-release; echo "$PRETTY_NAME"
echo "== node / pm2 / nginx / redis"; node -v; pm2 -v; nginx -v 2>&1; (redis-cli ping 2>&1 || true)
echo "== pm2 processes"; pm2 list
echo "== listening ports"; ss -ltnp | awk 'NR==1 || /LISTEN/ {print $4, $6}'
echo "== old app folder(s)"; pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{JSON.parse(s).forEach(p=>console.log(p.name,"->",p.pm2_env.pm_cwd,"PORT="+(p.pm2_env.PORT||"?")))}catch(e){}})'
echo "== nginx sites"; ls -l /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null
echo "== nginx: eatiefy blocks (proxy_pass / server_name / uploads)"; grep -RnE "server_name|proxy_pass|location|alias|root " /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | grep -iE "eatiefy|proxy_pass|uploads|socket|server_name"
echo "== uploads"; ls -ld /var/www/uploads; du -sh /var/www/uploads 2>/dev/null
echo "== disk / memory"; df -h /; free -m | head -2
