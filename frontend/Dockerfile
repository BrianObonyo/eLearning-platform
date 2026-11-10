FROM node:22-alpine AS build
WORKDIR /app/frontend
RUN apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/*
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
COPY images/ /app/images/
# The API URL is public information baked into the bundle (never put secrets in VITE_* vars).
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.28-alpine3.21
RUN apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/*
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
