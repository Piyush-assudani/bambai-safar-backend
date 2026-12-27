# The whole server: admin page, banner, push, and the WebSocket rooms, on one port
FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 DB_PATH=/data/bambai-safar.db
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4000
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
