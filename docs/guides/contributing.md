# 贡献指南

感谢您考虑为无尽修仙项目做出贡献！

## 如何贡献

### 报告Bug

如果您发现了bug，请通过以下方式报告：

1. 检查是否已有相同的issue
2. 创建新的issue，包含：
   - 清晰的标题
   - 详细的描述
   - 重现步骤
   - 预期行为
   - 实际行为
   - 截图（如果适用）
   - 环境信息（浏览器、操作系统等）

### 建议新功能

我们欢迎任何改进建议！

1. 创建issue描述您的想法
2. 说明为什么这个功能有用
3. 如果可能，提供实现思路

### 提交代码

#### 开发流程

1. **Fork 项目**
   ```bash
   git clone https://github.com/your-username/endlessWinter.git
   ```

2. **创建分支**
   ```bash
   git checkout -b feature/AmazingFeature
   ```

3. **进行修改**
   - 遵循代码规范
   - 添加必要的注释
   - 测试您的修改

4. **提交更改**
   ```bash
   git add .
   git commit -m "Add some AmazingFeature"
   ```

5. **推送到分支**
   ```bash
   git push origin feature/AmazingFeature
   ```

6. **创建 Pull Request**
   - 清晰描述您的更改
   - 关联相关的issue
   - 等待审核

#### 代码规范

- 使用有意义的变量名和函数名
- 添加清晰的注释
- 遵循ES6+语法
- 保持代码简洁易读
- 避免重复代码

#### 提交信息规范

使用清晰的提交信息：

- `feat:` 新功能
- `fix:` Bug修复
- `docs:` 文档更新
- `style:` 代码格式调整
- `refactor:` 重构
- `test:` 测试相关
- `chore:` 构建/工具相关

示例：
```
feat: 添加新的技能树系统
fix: 修复装备强化计算错误
docs: 更新API文档
```

### 代码审核标准

以 [docs/开发流程.md](../开发流程.md) 为准：设计 Review → 文档清单 → 实现 → 实现 Review。重点看：

- 功能是否正常工作，是否附回归用例
- SOLID / 文件体量（类 ≤ 250 行、新文件 ≤ 300 行）/ 无硬编码数值 / 战斗逻辑无 `Math.random`
- 逻辑层是否直接引用了 PIXI 或 DOM
- 文档是否同步（CHANGELOG、对应系统文档；新增/删除文件要改 README 与 `guides/development.md`）
- 含中文的文件是否只用了编辑工具修改（禁止 shell 文本替换）

### 测试

提交前至少 `npm test` 全绿；动了 `server.js` / 存档 / 充值跑 `npm run test:api`；动了场景、脚本顺序、资源加载跑 `npm run test:smoke`。详见 [TESTING.md](../TESTING.md)。

## 开发环境设置

见 [开发指南 · 环境搭建](./development.md)。最小路径：`npm install` → `npm start` → 浏览器打开 `http://localhost:3000`。

## 社区准则

- 尊重所有贡献者
- 建设性的批评和讨论
- 专注于对项目最有利的事情
- 友好和包容的环境

## 许可证

通过贡献代码，您同意您的代码将以MIT许可证发布。

## 需要帮助？

如果您有任何问题：

1. 查看现有文档
2. 搜索现有issues
3. 创建新的issue提问

---

再次感谢您的贡献！

**维护者**: 无尽修仙开发团队
