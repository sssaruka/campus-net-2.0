#!/usr/bin/env bash
# ============================================================
# 校园网 2.0 · 发布打包脚本
# 产物结构（与课程 nginx 模板一致）：
#   web/     静态站（HTML/CSS/JS）
#   server/  Express 后端（不含 node_modules/.env/uploads）
#   deploy/  部署素材
#   docs/    项目文档
# 用法：
#   bash deploy/scripts/release.sh v1.0.0-aliyun
# 产物：
#   dist/campus2.0-<版本>.tar.gz (+ .sha256)
# ============================================================
set -euo pipefail

VERSION="${1:?用法: bash deploy/scripts/release.sh <版本号，例如 v1.0.0-aliyun>}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/dist"
NAME="campus2.0-${VERSION}"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# 1) 静态站 → web/
mkdir -p "$STAGE/web"
cp "$ROOT"/*.html "$STAGE/web/"
cp -R "$ROOT/css" "$ROOT/js" "$STAGE/web/"

# 2) 后端 → server/（排除依赖、密钥、上传与日志）
mkdir -p "$STAGE/server"
cp -R "$ROOT/server/src" "$ROOT/server/scripts" "$ROOT/server/test" "$STAGE/server/"
cp "$ROOT/server/package.json" "$ROOT/server/package-lock.json" \
   "$ROOT/server/.env.example" "$STAGE/server/"

# 3) 部署素材与文档
cp -R "$ROOT/deploy" "$ROOT/docs" "$STAGE/"
cp "$ROOT/README.md" "$STAGE/"

# 4) 打包 + 校验和
mkdir -p "$OUT"
rm -f "$OUT/${NAME}.tar.gz" "$OUT/${NAME}.tar.gz.sha256"
tar -czf "$OUT/${NAME}.tar.gz" -C "$STAGE" web server deploy docs README.md
( cd "$OUT" && sha256sum "${NAME}.tar.gz" > "${NAME}.tar.gz.sha256" )

echo "已生成: dist/${NAME}.tar.gz"
cat "$OUT/${NAME}.tar.gz.sha256"
