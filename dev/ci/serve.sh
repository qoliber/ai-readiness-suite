#!/usr/bin/env bash
# Serves a release-gate project over HTTPS with nginx and PHP-FPM, using the project's own
# nginx.conf.sample, as a production host would. UCP's MCP routes answer only secure requests, so
# plain HTTP would hide them.
#
#   dev/ci/serve.sh <magento-root> <host> [php-version]
set -euo pipefail

root="$(cd "$1" && pwd)"
host="$2"
php="${3:-8.4}"
state="$root/var/release-gate-server"
mkdir -p "$state"

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$host" \
    -keyout "$state/key.pem" -out "$state/cert.pem" 2>/dev/null

cat > "$state/php-fpm.conf" <<CONF
[global]
error_log = $state/php-fpm.log
daemonize = yes
pid = $state/php-fpm.pid
[gate]
user = $(id -un)
listen = $state/php-fpm.sock
listen.mode = 0666
pm = dynamic
pm.max_children = 8
pm.start_servers = 2
pm.min_spare_servers = 1
pm.max_spare_servers = 4
php_admin_value[memory_limit] = 2G
php_admin_value[max_execution_time] = 120
php_admin_flag[opcache.enable] = on
CONF
# setup-php installs the FPM binary next to the CLI; distributions name it php-fpm<version>.
fpm=""
for candidate in "php-fpm$php" "/usr/sbin/php-fpm$php" php-fpm /usr/sbin/php-fpm; do
    if command -v "$candidate" >/dev/null 2>&1; then
        fpm="$(command -v "$candidate")"
        break
    fi
done
[ -n "$fpm" ] || { echo "No PHP-FPM binary for PHP $php was found." >&2; exit 1; }
"$fpm" --fpm-config "$state/php-fpm.conf"

sudo tee /etc/nginx/conf.d/release-gate.conf >/dev/null <<CONF
upstream fastcgi_backend {
    server unix:$state/php-fpm.sock;
}
server {
    listen 443 ssl;
    server_name $host;
    ssl_certificate $state/cert.pem;
    ssl_certificate_key $state/key.pem;
    set \$MAGE_ROOT $root;
    include $root/nginx.conf.sample;
}
CONF
sudo nginx -t
sudo systemctl restart nginx || sudo nginx
curl -sk -o /dev/null -w "storefront %{http_code}\n" "https://$host/"
