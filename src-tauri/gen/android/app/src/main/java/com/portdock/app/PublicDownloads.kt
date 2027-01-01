package com.portdock.app

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

object PublicDownloads {
  private const val TAG = "PortDockDownloads"
  private const val SUBFOLDER = "PortDock"

  @JvmStatic
  fun saveToPublicDownloads(
    context: Context,
    sourcePath: String,
    fileName: String,
    mimeType: String,
  ): String? {
    val srcFile = File(sourcePath)
    if (!srcFile.isFile) {
      Log.w(TAG, "Source file does not exist: $sourcePath")
      return null
    }

    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        saveViaMediaStore(context, srcFile, fileName, mimeType)
      } else {
        saveLegacyPublic(srcFile, fileName)
      }
    } catch (e: Exception) {
      Log.w(TAG, "Failed to save to public Download/$SUBFOLDER: ${e.message}", e)
      null
    }
  }

  private fun saveViaMediaStore(
    context: Context,
    srcFile: File,
    fileName: String,
    mimeType: String,
  ): String? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null

    val resolver = context.contentResolver
    val relativePath = "${Environment.DIRECTORY_DOWNLOADS}/$SUBFOLDER"
    val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI

    // Remove previous app-owned entry with the same name to avoid "file (1).apk".
    try {
      val selection =
        "${MediaStore.Downloads.DISPLAY_NAME} = ? AND (${MediaStore.Downloads.RELATIVE_PATH} = ? OR ${MediaStore.Downloads.RELATIVE_PATH} = ?)"
      val args = arrayOf(fileName, relativePath, "$relativePath/")
      resolver.delete(collection, selection, args)
    } catch (_: Exception) {
      // Non-fatal: MediaStore will auto-rename if an entry belongs to another app.
    }

    val values = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, fileName)
      put(MediaStore.Downloads.MIME_TYPE, mimeType)
      put(MediaStore.Downloads.RELATIVE_PATH, relativePath)
      put(MediaStore.Downloads.IS_PENDING, 1)
    }

    val uri = resolver.insert(collection, values) ?: return null
    return try {
      val outStream = resolver.openOutputStream(uri)
        ?: throw IllegalStateException("openOutputStream returned null for $uri")
      outStream.use { out ->
        FileInputStream(srcFile).use { input ->
          input.copyTo(out)
          out.flush()
        }
      }

      val doneValues = ContentValues().apply {
        put(MediaStore.Downloads.IS_PENDING, 0)
      }
      resolver.update(uri, doneValues, null, null)

      var actualName = fileName
      resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          val idx = c.getColumnIndex(MediaStore.Downloads.DISPLAY_NAME)
          if (idx >= 0) {
            val queried = c.getString(idx)
            if (!queried.isNullOrBlank()) {
              actualName = queried
            }
          }
        }
      }

      "Download/$SUBFOLDER/$actualName"
    } catch (e: Exception) {
      try {
        resolver.delete(uri, null, null)
      } catch (_: Exception) {
      }
      throw e
    }
  }

  @Suppress("DEPRECATION")
  private fun saveLegacyPublic(srcFile: File, fileName: String): String? {
    val downloadsRoot = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
    val targetDir = File(downloadsRoot, SUBFOLDER)
    if (!targetDir.exists() && !targetDir.mkdirs()) {
      return null
    }
    val destFile = File(targetDir, fileName)
    FileInputStream(srcFile).use { input ->
      FileOutputStream(destFile).use { out ->
        input.copyTo(out)
        out.flush()
      }
    }
    return "Download/$SUBFOLDER/$fileName"
  }
}
