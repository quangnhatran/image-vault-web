# Image Vault Web

Website Node.js + SQLite cho phép đăng ký, đăng nhập, đăng xuất, upload nhiều ảnh/thư mục ảnh, lưu ảnh lên server, ghi log auth và tải toàn bộ ảnh dạng ZIP.

## Chạy local

```bash
npm install
npm start
```

Mở:

```text
http://localhost:3000
```

## Biến môi trường

```bash
PORT=3000
SESSION_SECRET=chuoi-bi-mat-that-dai
STORAGE_ROOT=/var/data
```

- Khi chạy local, nếu không đặt `STORAGE_ROOT`, database nằm trong `data/` và ảnh nằm trong `uploads/`.
- Khi deploy, nên đặt `STORAGE_ROOT` vào thư mục persistent disk/volume, ví dụ `/var/data` trên Render hoặc `/data` trên Railway.

## Deploy Render

Render cần persistent disk để giữ SQLite database và ảnh upload sau khi redeploy/restart.

Cấu hình thủ công:

- Build Command: `npm install`
- Start Command: `npm start`
- Environment Variables:
  - `NODE_ENV=production`
  - `SESSION_SECRET=<chuỗi bí mật dài>`
  - `STORAGE_ROOT=/var/data`
- Persistent Disk:
  - Mount Path: `/var/data`
  - Size: tùy nhu cầu, ví dụ 1GB

Project cũng có sẵn `render.yaml` để deploy bằng Render Blueprint.

## Deploy Railway

- Tạo project từ GitHub repo.
- Add Volume, mount path ví dụ `/data`.
- Environment Variables:
  - `SESSION_SECRET=<chuỗi bí mật dài>`
  - `STORAGE_ROOT=/data`
- Start command: `npm start`

## Lưu ý bảo mật

Bản này phù hợp demo/học tập. Nếu dùng thật với nhiều người và nhiều ảnh, nên chuyển ảnh sang S3/R2/Supabase Storage và database sang PostgreSQL.
