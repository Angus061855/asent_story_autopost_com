# asent0618 限時動態

每天台灣時間 12:00、15:00 各發一張，依 1–20 順序循環。
GitHub 保存原始碼與素材；Cloudflare 排程直接呼叫 Meta，不經 GitHub Actions 排隊。
11:55、14:55 預先準備，12:00、15:00 發布。雲端及 Meta 處理仍可能延遲，不能保證秒級到達。

`public/stories` 是桌面「限時」1–20 的 JPEG 副本，保留原圖比例與內容；原檔未更動。
`manifest.json` 記錄原始檔對應；未納入額外的「網站介紹」圖片。

Cloudflare 使用 `IG_USER_ID` 變數與 `IG_ACCESS_TOKEN` 秘密設定，且帳號查詢必須返回 `asent0618`。
`/verify` 僅查詢帳號，不發布。完成實際發佈驗證後才將 `ENABLED` 改為 `true`。
`/health` 顯示是否已配置、是否啟用。預設停用，避免缺少授權時空跑。

STATE 的 `next` 是下一張編號。每個時段保存 prepared/publishing/published 狀態。
若發佈回應遺失，不自動重發；先核對 Instagram 與該時段紀錄，再人工修正。
停用方式：將 `ENABLED` 改回 `false` 並部署，不必刪除素材。

2026-11-26：舊 GitHub IG 連線曾被 Meta 拒絕（190/464）；已改用使用者重新授權的 Instagram Login，正式發布成功。

2026-11-26 更新：依使用者新版資料夾改為 20 張 1080×1920 素材；時間改為台灣 12:00、15:00。第 1 張已於台灣 17:58 實際發布，Meta 回讀確認成功；下一張為 2。
授權每七天嘗試更新一次，新授權僅存於私人 Cloudflare KV；不輸出至公開回應或日誌。更新授權尚未到可實測日期，不能視為已驗收。
