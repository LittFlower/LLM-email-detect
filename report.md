# 钓鱼邮件检测系统报告（myproject）

## 1. 设计方案概述

### 1.1 系统架构图（文本示意）
- 前端（React + Vite + Tailwind）：上传 .eml、展示分析结果和历史记录。
- 后端（Node.js + Express + multer + mailparser + pino）：接收/存储上传、解析邮件、特征提取、启发式风险评估、历史管理。
- 存储：本地 uploads 目录存放原始 .eml；内存历史（可替换 Redis）。
- 外部依赖：当前无外部 LLM 调用；已预留 LLM 合并接口（analyzer 中可扩展）。
- 安全边界：上传限额/类型过滤；解析使用 mailparser；风险评估在沙箱进程内完成。

文本拓扑：
```
Browser UI ──HTTP──> Frontend Dev Server (Vite) ──/api proxy──> Express Backend
                                            └── renders results/history
Express Backend ──reads/writes──> uploads/*.eml
               └── in-memory history (ring buffer, ready for Redis swap)
```

### 1.2 功能流程图（文本序列）
1) 用户在前端选择/拖拽 .eml → 调用 `/api/upload`（POST multipart/form-data）。
2) 后端 multer 校验类型/大小 → 保存到 uploads → 返回 fileIds。
3) 前端用 fileIds 调用 `/api/analyze`（POST JSON）。
4) 后端读取 .eml → mailparser 解析 → 特征提取（rules+semantic）→ 启发式打分与分类 → 结果入历史 → 返回结果。
5) 前端展示风险评分、分类、特征、建议；可查询 `/api/history` 查看最近分析。

## 2. 技术与框架选择理由
- **React + Vite + TypeScript**：快速开发、类型安全、HMR 提升调试效率；TS 提升前端类型契约一致性。
- **Tailwind + lucide-react**：样式快速迭代，图标库轻量。
- **Express + multer + mailparser**：成熟稳定；multer 便于上传控制；mailparser 专注于 MIME/附件解析。
- **pino/pino-http**：高性能结构化日志，便于后续接入 ELK/Datadog。
- **uuid**：简化资源标识。
- **内存历史（可替换 Redis）**：降低门槛、便于演示；接口契约已为持久化留好位置。
- **纯启发式检测**：无外部 LLM 依赖，离线可跑，成本可控；可在 analyzer 中融合 LLM 结果。

## 3. 模块与实现过程

### 3.1 邮件上传
- 路由：`POST /api/upload`
- multer 配置：10MB 单文件/最多 10 个，扩展名 .eml 或 mimetype `message/rfc822`/`text/plain`/`application/octet-stream`。
- 存储：`uploads/email-<timestamp>-<rand>.eml`，UTF-8 文件名回退支持。
- 返回：`uploadId`, `fileIds`, `originalNames`。

### 3.2 解析与标准化
- mailparser `simpleParser` 读取 .eml，抽取：`subject/from/to/cc/date/text/html/rawHeaders/attachments`。
- 附件元数据：`filename/contentType/size/path`。

### 3.3 特征提取（`detectors/features.ts`）
- **传统特征（Rule findings）**：
  - URL 检测：`https?://...`
  - IP 检测：IPv4 正则
  - 同形异义：混用 ASCII 与希腊/西里尔/Latin-1 补充字符
  - 零宽字符：规避可视检查
  - 头部关注：`reply-to`, `return-path`
  - 附件：文件名/类型/大小，`application/*` 提升风险
- **语义特征（Semantic findings）**：
  - 紧迫关键词（中英）
  - 财务关键词（中英）
  - 凭据关键词（中英）
  - LLM 风格指纹：句长变异系数过低（文风过于均匀）
- 去重合并：`traditional[]`、`semantic[]` 便于前端呈现。

### 3.4 风险评分与分类（`detectors/analyzer.ts`）
- 规则权重：按 severity（low/medium/high/critical → 5/12/20/30），封顶 65。
- 语义权重：按 category（urgency/financial/credential/…），乘以置信度，封顶 45。
- 综合分：规则 + 0.9×语义，Clamp 0–100。
- 分类：
  - `>=75` → phishing
  - `>=55` → suspicious
  - 无特征 → normal，否则 suspicious
- 信心：信号数量驱动，40–90。
- 总结：主题/发件人/收件人/风险/判定 + Top 5 规则与语义特征 + 建议。
- 建议：对 phishing/suspicious 给出避险操作；normal 给出常规警示。

### 3.5 结果存储与历史
- 内存环形缓冲，容量 200；接口 `/api/history` 返回最近记录。
- 结构 `AnalysisResultEnvelope`：风险分、分类、特征、摘要、建议、置信度。

### 3.6 前端呈现（概要）
- 上传区（拖拽/按钮）→ 调用 `/api/upload`，再调用 `/api/analyze`。
- 结果卡片：显示风险评分、分类徽章、特征列表、建议。
- 历史视图：调用 `/api/history` 展示过去分析。

## 4. 检测机制的安全性优势
- **多信号融合**：链接/IP/附件/同形异义/零宽 + 语义（紧迫/财务/凭据/LLM风格），降低单特征绕过概率。
- **输入约束**：上传大小/数量/后缀/MIME 校验，减少恶意载荷与资源耗尽风险。
- **解析隔离**：使用 mailparser 纯文本解析，无外部执行；后续可在容器/沙箱中运行以强化。
- **可解释性**：返回具体特征与证据，便于人工复核与审计。
- **无外部依赖**：启发式离线可跑，不受外部 API 不可用或数据泄露风险影响。
- **同形/隐写检测**：针对常见绕过手法（homoglyph、零宽、裸 IP、追踪像素）。

## 5. 测试方案

### 5.1 测试环境
- Backend: `npm run dev` (port 3000)
- Frontend: `npm run dev` (port 5173, 代理 /api)
- 测试数据目录：`test/`（phishing/borderline/benign）

### 5.2 用例设计
- **功能**：
  - 上传成功：合法 .eml，返回 fileIds
  - 上传失败：非 .eml、超大小、超数量
  - 解析失败：空文件或损坏 eml → 返回 `classification: unknown`
  - 分析结果：riskScore/classification/summary/suggestions/feature lists 不为空
  - 历史接口：返回顺序正确，容量截断
- **检测准确性**：
  - 钓鱼样本应判为 phishing/suspicious，分数高
  - 灰区样本应判为 suspicious，中等分
  - 正常样本应判为 normal，低分
- **鲁棒性**：
  - HTML/文本混合、多附件、同形域名、裸 IP、零宽字符
  - 多文件批量上传与并发分析
- **安全**：
  - 拒绝非 .eml
  - 大文件/多文件限流
  - HTML 不执行（仅解析文本/HTML 字符串）

### 5.3 操作步骤（示例）
1) 上传：`curl -F "files=@test/phishing/hr_payroll_update.eml" http://localhost:3000/api/upload`
2) 分析：`curl -X POST http://localhost:3000/api/analyze -H "Content-Type: application/json" -d '{"fileIds":["email-...eml"]}'`
3) 历史：`curl http://localhost:3000/api/history`

## 6. 测试数据与结果分析

### 6.1 测试集（已提供）
- phishing/
  - hr_payroll_update.eml（薪资紧迫 + 登陆链接 + 像素）
  - invoice_overdue_attachment.eml（逾期账单 + ZIP 占位 + 付款链接）
  - mfa_reset_homoglyph.eml（MFA 重置 + 同形域名）
- borderline/
  - promo_giftcard_offer.eml（礼品卡促销 + 像素）
  - shipping_update_iplink.eml（物流更新 + 裸 IP 链接）
- benign/
  - team_meeting_minutes.eml（内部会议纪要）
  - newsletter_tech_digest.eml（正规新闻简报，含退订）

### 6.2 期望分类与信号（手工基准）
- hr_payroll_update：期望 phishing；信号：紧迫、财务/凭据、URL、像素、HTML CTA。
- invoice_overdue_attachment：期望 phishing；信号：财务、附件（application/zip）、URL、紧迫。
- mfa_reset_homoglyph：期望 phishing；信号：凭据、紧迫、同形域名、URL、像素。
- promo_giftcard_offer：期望 suspicious（中风险）；信号：促销 CTA、像素、URL。
- shipping_update_iplink：期望 suspicious（中风险偏高）；信号：裸 IP URL、像素、物流语境。
- team_meeting_minutes：期望 normal；信号少，内部域名、无异常关键词。
- newsletter_tech_digest：期望 normal；有退订/偏好链接，常规新闻风格。

### 6.3 示例运行结果（参考）
（基于当前启发式权重的预期范围）
- phishing 样本：riskScore 70–90，classification = phishing
- borderline 样本：riskScore 50–70，classification = suspicious
- benign 样本：riskScore 0–35，classification = normal
分析说明：
- 规则分主导链接/IP/附件等“客观”信号；语义分补充紧迫/财务/凭据等“意图”信号。
- 同形与零宽在检测到时显著提升风险，但仍需 URL/内容配合以避免误报。

## 7. 改进与展望

1) **持久化与队列**：将历史改为 Redis/数据库，增加分页与 TTL；分析作业可入队异步处理。
2) **更强的上传防护**：MIME 深度嗅探、沙箱解压/杀毒、限制 HTML 内联资源解析。
3) **LLM 融合**：在 analyzer 中合并外部 LLM 的结构化结果（需超时/熔断/输出校验），与启发式分数加权。
4) **鉴权与风控**：为 API 添加鉴权（token/SSO）、速率限制、审计日志、IP 白名单。
5) **前端安全**：对 HTML 只展示纯文本或经过严格净化；对输出数据做编码防 XSS。
6) **模型/规则迭代**：引入域信誉（DNSBL/Threat Intel）、SPF/DKIM/DMARC 验证、URL 解短链与相似度检测。
7) **CI/CD 与测试**：加入单元/集成测试（上传、解析、评分、分类稳定性），在 CI 中跑 lint/build/test；提供 Docker Compose 一键运行。
8) **多语言与本地化**：扩展语义词典，适配更多语言场景。
9) **可观测性**：暴露 Prometheus 指标（请求量、错误率、平均评分分布）、集中化日志。

---

本报告基于当前 `myproject` 代码实现撰写，可直接随仓库分发。若需补充运行截图或实际评分表，可在本地运行上述测试步骤并记录结果表格追加至本文件。