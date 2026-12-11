# GAP-011 安全审计合同计划

## 范围

明确加密对象和审计字段，覆盖 `NFR-013`、`NFR-014`。

## 非范围

- 不引入企业级合规系统。
- 不做多租户审计。
- 不处理外部 KMS 集成。

## 涉及文件

- `src/platform/services/security/`
- `src/platform/utils/config/config_security.ts`
- `src/platform/services/artifact/access_control.ts`
- `test/unit/security/crypto.test.js`
- `test/unit/security/audit.test.js`
- `test/prd/security_audit_acceptance.test.ts`

## 任务步骤

- `T-01` 定义敏感对象清单：密钥、敏感配置、令牌、关键路径。
- `T-02` 定义审计字段：actor、action、target、time、result、reason。
- `T-03` 补加密或脱敏持久化测试。
- `T-04` 补关键操作审计记录测试。

## 验收标准

- 敏感配置不以明文写入持久化位置。
- 关键操作产生结构化审计记录。
- 审计记录可用于定位谁在何时对什么对象做了什么操作以及结果。

## 验证命令

- `bun test test/unit/security/crypto.test.js`
- `bun test test/unit/security/audit.test.js`
- `bun test test/prd/security_audit_acceptance.test.ts`
- `npm run test:prd`

## 回滚/风险

- 回滚方式：恢复安全服务、配置安全和测试变更。
- 风险：测试路径在当前仓库可能不存在，执行时应先创建最小测试目录，不要混入无关安全重构。
