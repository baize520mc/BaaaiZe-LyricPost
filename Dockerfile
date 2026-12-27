# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim

# 运行期依赖：ffmpeg 用于视频合成，Noto CJK 字体用于中文歌词渲染
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN npm install -g pnpm@10.29.3 --registry=$NPM_REGISTRY

# 先复制全部源码再安装：postinstall 的 nuxt prepare 需要 nuxt.config
COPY . .

RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --registry=$NPM_REGISTRY \
 && pnpm build

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/app/data \
    RENDER_MAX_CONCURRENCY=3 \
    RENDER_TTL_MINUTES=15

VOLUME ["/app/data"]
EXPOSE 3000

CMD ["node", ".output/server/index.mjs"]
