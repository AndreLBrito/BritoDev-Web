FROM node:24-bookworm-slim AS frontend
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends unzip && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY angular.json tsconfig*.json ./
COPY public public
COPY scripts scripts
COPY src src
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend
WORKDIR /build
COPY backend/SchizoSync.Api/SchizoSync.Api.csproj backend/SchizoSync.Api/
RUN dotnet restore backend/SchizoSync.Api
COPY backend/SchizoSync.Api backend/SchizoSync.Api
RUN dotnet publish backend/SchizoSync.Api --no-restore -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
RUN install -d -m 0700 -o "$APP_UID" /state /state/keys /state/media /state/logs
COPY --from=backend /out .
COPY --from=frontend /build/dist/britodev-web/browser /app/web
ENV Hosting__WebRoot=/app/web ASPNETCORE_URLS=http://127.0.0.1:8080
USER $APP_UID
ENTRYPOINT ["dotnet", "SchizoSync.Api.dll"]
