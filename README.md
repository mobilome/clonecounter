# 🧫 细胞克隆计数 (Clone Counter)

> 基于图像处理的细胞克隆自动检测与计数工具 —— [转座子实验室 (TnLab)](https://www.mobilome.cn)

## 功能简介

上传细胞培养平皿的扫描图像，自动检测并计数细胞克隆。支持：

- **多格式图像**：JPG、PNG、BMP、TIFF
- **批量处理**：一次上传多张图片，支持全部计数或单张计数
- **ROI 编辑**：支持 8 个感兴趣区域（ROI），可拖拽调整位置和大小
- **手动修正**：支持手动添加/删除克隆标记
- **结果导出**：导出 CSV 格式的计数结果
- **任务管理**：基于任务 ID 的组织方式，支持任务恢复

## 技术栈

| 类别 | 技术 |
|------|------|
| 后端框架 | Flask (Python 3.12) |
| 图像处理 | OpenCV、scikit-image、NumPy、SciPy |
| 前端 | 原生 HTML/CSS/JS（无框架） |
| 容器化 | Docker + docker-compose |
| 环境管理 | Conda |

## 快速开始

### 方式一：Conda 环境（推荐本地开发）

```bash
# 安装依赖并启动
bash run.sh
```

脚本会自动创建 `clonecounter` conda 环境、安装依赖，并启动应用。

默认访问地址：`http://localhost:5000`

### 方式二：Docker 部署

```bash
# 构建并启动
docker-compose up -d

# 或手动构建镜像
cd docker && bash build-and-save-img.sh
```

默认映射端口：`57752:5000`，访问 `http://localhost:57752`

### 方式三：手动安装

```bash
pip install -r requirements.txt
python app.py
```

## 项目结构

```
├── app.py                  # Flask 后端主程序
├── requirements.txt        # Python 依赖（本地开发）
├── run.sh                  # Conda 环境启动脚本
├── docker-compose.yml      # Docker Compose 配置
├── static/                 # 前端静态资源
│   ├── index.html          # 主页面
│   ├── app.js              # 前端逻辑
│   └── styles.css          # 样式
├── docker/                 # Docker 相关文件
│   ├── Dockerfile          # 镜像构建文件
│   ├── docker-requirements.txt
│   └── build-and-save-img.sh
└── tasks/                  # 任务数据（运行时生成，已 gitignore）
```

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `5000` | 应用监听端口 |

## 许可证

内部工具，仅供转座子实验室使用。

---

**TnLab** · [mobilome.cn](https://www.mobilome.cn)
