package dev.taskdesk.mobile.push

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import com.google.firebase.messaging.RemoteMessage
import dev.taskdesk.mobile.DreamshiftApp
import dev.taskdesk.mobile.MainActivity
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ServiceController
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class DreamshiftMessagingTest {
    private lateinit var service: ServiceController<DreamshiftMessaging>
    private lateinit var notifications: NotificationManager

    @Before
    fun start() {
        val app = RuntimeEnvironment.getApplication()
        shadowOf(app).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
        notifications = requireNotNull(app.getSystemService(NotificationManager::class.java))
        notifications.createNotificationChannel(NotificationChannel(DreamshiftApp.CHANNEL_OTHER, "Other", NotificationManager.IMPORTANCE_DEFAULT))
        service = Robolectric.buildService(DreamshiftMessaging::class.java).create()
    }

    @After
    fun stop() { service.destroy() }

    private fun push(title: String, open: String, vararg data: Pair<String, String>) {
        service.get().onMessageReceived(RemoteMessage.Builder("test").setData(mapOf("title" to title, "open" to open, *data)).build())
    }

    private fun shown() = notifications.activeNotifications.associateBy { it.notification.extras.getString(Notification.EXTRA_TITLE) }

    @Test
    fun `to-do reminders coexist and a repeat updates only its own reminder`() {
        push("Pay rent", "todos", "todo" to "rent")
        push("Call dentist", "todos", "todo" to "dentist")
        push("Read logs", "todos", "todoTask" to "chat", "todoIndex" to "0")
        push("Check deployment", "todos", "todoTask" to "chat", "todoIndex" to "1")
        push("Pay rent today", "todos", "todo" to "rent")

        assertEquals(4, notifications.activeNotifications.size)
        assertEquals(setOf("Pay rent today", "Call dentist", "Read logs", "Check deployment"), shown().keys)
    }

    @Test
    fun `separate approvals keep their own tap targets`() {
        push("Approve sign-in", "vault", "grant" to "login")
        push("Approve payment", "vault", "grant" to "payment")

        val grants = shown().mapValues { (_, shown) ->
            shadowOf(shown.notification.contentIntent).savedIntent.getStringExtra(MainActivity.EXTRA_GRANT)
        }
        assertEquals(mapOf("Approve sign-in" to "login", "Approve payment" to "payment"), grants)
    }
}
