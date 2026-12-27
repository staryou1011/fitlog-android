package expo.modules.fitlogsteps

import android.app.Activity
import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView

class StepsPrivacyActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val padding = (24 * resources.displayMetrics.density).toInt()
    val notice = TextView(this).apply {
      textSize = 17f
      setPadding(padding, padding, padding, padding)
      text = """FitLog · 步数隐私说明

经你授权，FitLog 仅在前台读取健康连接中含今天在内近 7 天的每日总步数，用于本机看板和趋势。不会写入健康连接，不读取位置，也不在后台读取健康数据。

可单独授权手机计步器。其增量仅供本机参考，不作为全天步数上传。你也可以不授权，直接手动录入。

每日数据保存在本机。仅在你选择同步至自己的 GitHub 私有仓库后，才会发送每日步数、日期、时区、来源和更新时间；仓库协作者可以看到这些记录。关闭上传不会删除已有文件或提交历史。

可在系统健康连接和应用权限中撤销授权，在 FitLog 同步设置中关闭上传。清除应用数据可删除本机记录；远端数据需另行在自己的仓库管理。"""
    }
    setContentView(ScrollView(this).apply { addView(notice) })
  }
}
