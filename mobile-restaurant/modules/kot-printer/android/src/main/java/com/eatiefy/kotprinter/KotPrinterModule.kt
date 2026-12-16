package com.eatiefy.kotprinter

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID

/** Sends ESC/POS bytes to a thermal printer. JS API: src/lib/kot.js. Android only. */
class KotPrinterModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  private val lock = Any()

  override fun definition() = ModuleDefinition {
    Name("KotPrinter")

    /** Printers already paired in the phone's Bluetooth settings. Needs BLUETOOTH_CONNECT on 12+. */
    AsyncFunction("getPairedDevices") {
      adapter().bondedDevices.map { mapOf("name" to (it.name ?: it.address), "address" to it.address) }
    }

    /** data: one char per byte (ESC/POS commands and ASCII text). */
    AsyncFunction("printBluetooth") { address: String, data: String ->
      synchronized(lock) {
        val device = adapter().getRemoteDevice(address)
        val bytes = data.toByteArray(Charsets.ISO_8859_1)
        val socket = try {
          open(device.createRfcommSocketToServiceRecord(SPP))
        } catch (e: IOException) {
          // Many low-cost printers only accept an unpaired-security channel.
          try {
            open(device.createInsecureRfcommSocketToServiceRecord(SPP))
          } catch (e2: IOException) {
            throw CodedException("Could not connect to the printer. Check that it is on and in range.")
          }
        }
        socket.use {
          it.outputStream.write(bytes)
          it.outputStream.flush()
          // Closing straight away drops the tail of the ticket on some printers.
          Thread.sleep(600)
        }
      }
    }

    AsyncFunction("printNetwork") { host: String, port: Int, data: String ->
      synchronized(lock) {
        try {
          Socket().use {
            it.connect(InetSocketAddress(host, port), 5000)
            it.getOutputStream().write(data.toByteArray(Charsets.ISO_8859_1))
            it.getOutputStream().flush()
          }
        } catch (e: IOException) {
          throw CodedException("Could not reach the printer at $host:$port.")
        }
      }
    }
  }

  private fun adapter(): BluetoothAdapter {
    val adapter = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
      ?: throw CodedException("This phone has no Bluetooth.")
    if (!adapter.isEnabled) throw CodedException("Turn on Bluetooth and try again.")
    return adapter
  }

  private fun open(socket: BluetoothSocket): BluetoothSocket {
    try {
      socket.connect()
    } catch (e: IOException) {
      runCatching { socket.close() }
      throw e
    }
    return socket
  }

  private companion object {
    /** Serial Port Profile, used by Bluetooth thermal printers. */
    val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
  }
}
