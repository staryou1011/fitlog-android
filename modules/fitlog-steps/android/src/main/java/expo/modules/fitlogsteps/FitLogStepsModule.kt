package expo.modules.fitlogsteps

import android.os.Build
import android.os.SystemClock
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FitLogStepsModule : Module() {
  private val counter = StepCounter()
  @Volatile private var foreground = true

  override fun definition() = ModuleDefinition {
    Name("FitLogSteps")

    AsyncFunction("available") {
      val context = appContext.reactContext
      mapOf(
        "health" to (context != null && Build.VERSION.SDK_INT >= 34 && runCatching { HealthSteps.available(context) }.getOrDefault(false)),
        "counter" to (context != null && runCatching { counter.available(context) }.getOrDefault(false))
      )
    }

    AsyncFunction("readHealth") { promise: Promise ->
      val context = appContext.reactContext
      if (context != null && Build.VERSION.SDK_INT >= 34 && appContext.currentActivity != null && foreground) {
        val deadline = SystemClock.elapsedRealtime() + 6000
        HealthSteps.read(context, { foreground && SystemClock.elapsedRealtime() < deadline }) { promise.resolve(it) }
      } else promise.resolve(null)
    }

    AsyncFunction("readCounter") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null || appContext.currentActivity == null || !foreground) promise.resolve(null)
      else counter.read(context) { promise.resolve(it) }
    }

    OnActivityEntersForeground { foreground = true }
    OnActivityEntersBackground {
      foreground = false
      counter.cancel()
    }
    OnDestroy {
      foreground = false
      counter.cancel()
    }
  }
}
