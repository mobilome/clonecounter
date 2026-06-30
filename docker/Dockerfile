# clonecounter - Docker 镜像
# 基于 Python 3.12，使用 gunicorn 作为生产级 WSGI 服务器

FROM python:3.12-slim

# 环境变量
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FLASK_APP=app.py \
    APP=cropdish

# 安装 OpenCV 所需的系统依赖
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# 工作目录（代码将通过 volume 挂载到 /app 下）
WORKDIR /app

# 安装 Python 依赖（合并两个项目的 requirements）
COPY docker-requirements.txt .
RUN pip install --no-cache-dir -r docker-requirements.txt

# 暴露端口
EXPOSE 5000

# 使用 gunicorn 启动
# --workers 1：并发由 app 内的 ProcessPoolExecutor 统一管理
# --worker-class gthread：支持多线程处理 HTTP 请求
# --threads：HTTP 请求线程数（计算进程池独立）
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "1", "--worker-class", "gthread", "--threads", "8", "--timeout", "900", "app:app"]
