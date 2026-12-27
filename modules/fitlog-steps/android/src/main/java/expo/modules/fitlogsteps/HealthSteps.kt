package expo.modules.fitlogsteps

import android.annotation.TargetApi
import android.content.Context
import android.health.connect.AggregateRecordsRequest
import android.health.connect.AggregateRecordsResponse
import android.health.connect.HealthConnectException
import android.health.connect.HealthConnectManager
import android.health.connect.TimeInstantRangeFilter
import android.health.connect.datatypes.StepsRecord
import android.os.OutcomeReceiver
import java.time.Instant
import java.time.ZoneId

@TargetApi(34)
internal object HealthSteps {
  fun available(context: Context) = context.getSystemService(HealthConnectManager::class.java) != null

  fun read(context: Context, active: () -> Boolean, complete: (Map<String, Double?>?) -> Unit) {
    val manager = context.getSystemService(HealthConnectManager::class.java) ?: return complete(null)
    val metric = StepsRecord.STEPS_COUNT_TOTAL
    val zone = ZoneId.systemDefault()
    val now = Instant.now()
    val today = now.atZone(zone).toLocalDate()
    val counts = mutableMapOf<String, Double?>()
    fun next(offset: Int) {
      if (!active()) return complete(null)
      if (offset == 7) return complete(counts)
      val day = today.minusDays(offset.toLong())
      val start = day.atStartOfDay(zone).toInstant()
      val end = if (offset == 0) now else day.plusDays(1).atStartOfDay(zone).toInstant()
      if (start >= end) return next(offset + 1)
      try {
        val range = TimeInstantRangeFilter.Builder().setStartTime(start).setEndTime(end).build()
        val request = AggregateRecordsRequest.Builder<Long>(range).addAggregationType(metric).build()
        manager.aggregate(request, context.mainExecutor,
          object : OutcomeReceiver<AggregateRecordsResponse<Long>, HealthConnectException> {
            override fun onResult(result: AggregateRecordsResponse<Long>) {
              try {
                counts[day.toString()] = result.get(metric)?.toDouble()
              } catch (error: Exception) {
                return complete(null)
              }
              next(offset + 1)
            }
            override fun onError(error: HealthConnectException) = complete(null)
          })
      } catch (error: Exception) {
        complete(null)
      }
    }
    next(0)
  }
}
