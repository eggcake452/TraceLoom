FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY public ./public
COPY server.mjs local.mjs history.mjs ./
RUN mkdir /app/.data && chown node:node /app/.data
ENV BIND=0.0.0.0
USER node
EXPOSE 3721
CMD ["node","server.mjs"]

