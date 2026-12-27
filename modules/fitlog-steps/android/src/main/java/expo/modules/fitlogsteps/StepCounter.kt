package expo.modules.fitlogsteps

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings

internal class StepCounter : SensorEventListener {
  private val handler = Handler(Looper.getMainLooper())
  private var manager: SensorManager? = null
  private var pending: ((Map<String, Double>?) -> Unit)? = null
  private var boot = -1
  private val timeout = Runnable { finish(null) }

  fun available(context: Context) = context.getSystemService(SensorManager::class.java)
    ?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null

  fun read(context: Context, complete: (Map<String, Double>?) -> Unit) {
    handler.post {
      finish(null)
      pending = complete
      try {
        val sensors = context.getSystemService(SensorManager::class.java)
        val counter = sensors?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
        boot = Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1)
        if (counter == null || boot < 0) return@post finish(null)
        manager = sensors
        if (sensors.registerListener(this, counter, SensorManager.SENSOR_DELAY_NORMAL, handler)) {
          handler.postDelayed(timeout, 5000)
        } else finish(null)
      } catch (error: Exception) {
        finish(null)
      }
    }
  }

  fun cancel() { handler.post { finish(null) } }

  private fun finish(sample: Map<String, Double>?) {
    handler.removeCallbacks(timeout)
    runCatching { manager?.unregisterListener(this) }
    manager = null
    val complete = pending
    pending = null
    complete?.invoke(sample)
  }

  override fun onSensorChanged(event: SensorEvent) {
    val count = event.values.firstOrNull()?.toDouble() ?: return
    val age = (SystemClock.elapsedRealtimeNanos() - event.timestamp).coerceAtLeast(0L) / 1000000
    finish(mapOf("count" to count, "boot" to boot.toDouble(), "time" to (System.currentTimeMillis() - age).toDouble()))
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
