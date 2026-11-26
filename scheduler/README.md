# asent0618 限時動態

每天台灣時間 15:00、20:00 各發一張，依 1–23 順序循環。
GitHub 保存原始碼與素材；Cloudflare 排程直接呼叫 Meta，不經 GitHub Actions 排隊。
14:55、19:55 預先準備，15:00、20:00 發布。雲端及 Meta 處理仍可能延遲，不能保證秒級到達。

`public/stories` 是桌面「限時」1–23 的 JPEG 副本，保留原圖比例與內容；原檔未更動。
`manifest.json` 記錄原始檔對應；未納入額外的「網站介紹」圖片。

Cloudflare 需要 `IG_USER_ID`、`IG_ACCESS_TOKEN` 兩個秘密設定，且帳號查詢必須返回 `asent0618`。
`/verify` 僅查詢帳號，不發布。完成實際發佈驗證後才將 `ENABLED` 改為 `true`。
`/health` 顯示是否已配置、是否啟用。預設停用，避免缺少授權時空跑。

STATE 的 `next` 是下一張編號。每個時段保存 prepared/publishing/published 狀態。
若發佈回應遺失，不自動重發；先核對 Instagram 與該時段紀錄，再人工修正。
停用方式：將 `ENABLED` 改回 `false` 並部署，不必刪除素材。

2026-11-26：舊 GitHub IG 連線實測被 Meta 拒絕（190/464），尚未完成正式發佈驗收。
