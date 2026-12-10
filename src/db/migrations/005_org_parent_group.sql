-- 005：供应商增加「所属集团」。
--
-- 云厂商和它的模型厂商通常是同一集团下的两个主体：阿里云百炼 / 通义千问、火山方舟 / 字节跳动豆包、
-- 腾讯云 / 腾讯混元、百度千帆 / 百度文心。模型只登记在模型厂商名下，云厂商通过 parent_group 与之关联。
-- parent_group 只是展示用的文本，不建外键。
--
-- 「每个模型必须关联一个 model_vendor 类型的供应商」由导入校验（src/db/seed.ts）强制：
-- SQLite 无法在迁移事务内重建被 offers 等表引用的 models 表，所以不在库层加 NOT NULL。

ALTER TABLE organizations ADD COLUMN parent_group TEXT;

PRAGMA user_version = 5;
