FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache python3 py3-pip \
    && python3 -m venv /opt/knowledge-venv \
    && /opt/knowledge-venv/bin/pip install --no-cache-dir pypdf==6.21.4
COPY --chown=node:node server.mjs knowledge.mjs knowledge_reader.py widget.js test.html ./
USER node
ENV PORT=8080 KNOWLEDGE_PORT=8090 KNOWLEDGE_ROOT=/knowledge KNOWLEDGE_PYTHON=/opt/knowledge-venv/bin/python PYTHONDONTWRITEBYTECODE=1
EXPOSE 8080 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","/app/server.mjs"]
