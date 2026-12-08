# 论文终稿逐页版式审计报告

- 目标 PDF：`C:\Users\11385\Desktop\bj\docs\论文终稿\论文终稿.pdf`
- 总页数：`112`（目录页：`[6, 7, 8]`，正文起始 PDF 页：`9`）
- 目录条目校验：`77` 条，页码不匹配 `0` 条
- 存在任意问题页数：`5`

## 问题类型汇总

| 类型 | 数量 |
| :--- | ---: |
| `table_outer_vborder` | 2 |
| `cell_1char_wrap` | 2 |
| `large_blank` | 1 |

## 逐页问题明细

- **P063**：[WARN]table_outer_vborder: 表格含左右外竖线（参考论文无左右外边框）
- **P092**：[WARN]table_outer_vborder: 表格含左右外竖线（参考论文无左右外边框）
- **P096**：[WARN]large_blank: 非章末大留白 max_y=413pt (剩余 12.1cm), 下页首图为 12.6x17.8cm
- **P104**：[WARN]cell_1char_wrap: 单元格单字折行 '录' @ x=299,y=637
- **P105**：[WARN]cell_1char_wrap: 单元格单字折行 '过' @ x=430,y=164
