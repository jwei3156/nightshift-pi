FROM node:22-bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive \
    PLAYWRIGHT_BROWSERS_PATH=/opt/browsers \
    NODE_PATH=/usr/local/lib/node_modules \
    OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
    PYTHONDONTWRITEBYTECODE=1 LANG=C.UTF-8
RUN apt-get -o Acquire::Retries=3 update && apt-get install -y --no-install-recommends \
    ca-certificates git curl unzip ripgrep python3 python3-pip python3-venv \
    python3-pandas python3-openpyxl python3-pytest python3-xlsxwriter fonts-noto-cjk \
    && ln -s /usr/bin/python3 /usr/local/bin/python && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /opt/pi && cd /opt/pi \
    && echo '{"private":true,"dependencies":{"@earendil-works/pi-coding-agent":"1.10.0"},"overrides":{"@earendil-works/pi-coding-agent":{"semver":"7.8.6","minimatch":"11.0.10"}}}' > package.json \
    && npm install --ignore-scripts --no-audit --no-fund \
    && ln -s /opt/pi/node_modules/.bin/pi /usr/local/bin/pi \
    && npm install -g --no-audit --no-fund playwright@1.66.0 \
    && playwright install --with-deps --only-shell chromium \
    && chmod -R a+rX /opt/browsers && rm -rf /var/lib/apt/lists/* /root/.npm
COPY tools.mjs /opt/tools.mjs
WORKDIR /work
USER node
ENTRYPOINT ["pi"]
