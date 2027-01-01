package com.portdock.app

import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    val statusBarScrim = Color.parseColor("#0D0E11")
    val navBarScrim = Color.parseColor("#13151A")
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(statusBarScrim),
      navigationBarStyle = SystemBarStyle.dark(navBarScrim),
    )
    window.decorView.setBackgroundColor(navBarScrim)
    super.onCreate(savedInstanceState)
  }
}
