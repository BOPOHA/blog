---
layout: post
title: "Upgrade the original Banana Pi M4 to Fedora 45"
date: 2026-12-01T00:29:38+01:00
description: "Download the SPI updater, install BOPOHA U-Boot, write a Fedora SD card, and start the original BPI-M4."
tags: [linux, fedora, banana-pi, bpi-m4, spi]
draft: false
---

This guide upgrades the original Banana Pi M4 with RTD1395 and **2 GiB RAM**.
Start with 64-bit Armbian or Ubuntu on the original SD card.
The board must have a working Linux boot NOR device at `/dev/mtd0`.
It must expose the complete 16 MiB chip.

The original BPI-SINOVOIP setup uses a U-Boot in SPI and a second U-Boot on SD.
It uses Linux 4.9, or Linux 5.9 with Armbian.
BOPOHA SPI uses one U-Boot to load Linux and initramfs from SD.
The new SD card runs Fedora 45 with the BOPOHA Linux 7.x kernel.
Both boot paths still use the board's original early boot components.

COPR compiles BOPOHA U-Boot from source. The firmware RPM contains that loader,
not a complete SPI chip image. The build does not use prebuilt BPI-SINOVOIP boot binaries.
On the board, the updater reads SPI. It retains boot code, DDR memory records,
the First Stage Boot Loader (FSBL), and factory data.
It combines these bytes with BOPOHA U-Boot to make a complete target image.
It then erases and programs only the blocks that differ, and verifies the complete chip.
This is selective SPI flashing. See [how the SPI update works](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/SPI-UPDATE.md).

You need a Fedora computer, an SD reader, and a second SD card of at least 2 GB.
Keep the original card. Connect the board to Ethernet and keep power connected during the SPI write.
The install blocks use `set -e` to stop the shell if a command fails.
Run each block in the terminal specified by its instructions.

## 1. Install the download tools on the board

Open a root terminal on the running Armbian or Ubuntu board:

```bash
set -e
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl libarchive-tools
```

## 2. Download, extract, and update SPI

Run this block in the same board root terminal.
Use `bsdtar` to extract the RPM files. Use tools version 2.2 or later.
This version checks U-Boot code, SHA256 padding, and digest before any SPI write.
Versions 2.1 and earlier must not be used for BPI-SINOVOIP loader restoration.
The RPM URLs below are the tested builds, not a latest-version link.
Update them only after the same checks.

```bash
set -e
mkdir -m 0700 /root/bpi-m4-upgrade
cd /root/bpi-m4-upgrade
mkdir root
curl -fL 'https://download.copr.fedorainfracloud.org/results/vorona/bpi-m4/fedora-45-aarch64/11419362-bpi-m4-spi-tools/bpi-m4-spi-tools-2.2-1.gite218f4e1230c.fc45.aarch64.rpm' -o tools.rpm
curl -fL 'https://download.copr.fedorainfracloud.org/results/vorona/bpi-m4/fedora-45-aarch64/11418704-bpi-m4-spi/bpi-m4-spi-2027.01~rc3-13.git8685107b6a2d.fc45.aarch64.rpm' -o firmware.rpm
bsdtar -xf tools.rpm -C root
bsdtar -xf firmware.rpm -C root
./root/usr/bin/bpi-m4-spi flash 2 /root/bpi-m4-upgrade/update /dev/mtd0
poweroff
```

The updater saves the original SPI in
`/root/bpi-m4-upgrade/update/stage/ORIGINAL.BIN` on the original SD card.
Keep that card and the complete private `update/` directory for recovery.
If a command fails, stop and keep the board powered on.
If Linux has no whole-chip NOR device, use the
[UART installation guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/RECOVERY.md).

## 3. Write the Fedora SD card

Run the next block on your **Fedora computer**, as your regular user.
Insert the second SD card into the reader. Unmount its partitions.
Replace `/dev/sdX` with the whole SD card device.
The command replaces all data on that selected card.
`make flash` asks for your sudo password to create the image and write the card.

Use your public SSH key in the `cp` command. The example uses `id_ed25519.pub`.

```bash
set -e
sudo dnf install -y git make dnf5 rpm util-linux e2fsprogs qemu-user-static-aarch64
sudo systemctl restart systemd-binfmt
git clone https://github.com/BOPOHA/BPI-M4-IMAGE.git
cd BPI-M4-IMAGE
mkdir -p user-config/home/fedora/.ssh
cp "$HOME/.ssh/id_ed25519.pub" user-config/home/fedora/.ssh/authorized_keys
make flash DEVICE=/dev/sdX
```

`make flash` creates the image from Fedora and COPR RPMs, then writes the card.
Wait for the command to finish before removing the card.

## 4. Start Fedora

Disconnect power from the board. Replace the original SD card with the new Fedora card.
Connect Ethernet, then reconnect power.

Try the IP address from your previous SSH session first.
DHCP can assign a different IP, even when the MAC stays the same.

BOPOHA SPI derives the Ethernet MAC from the SD card's identity.
The same card keeps the same MAC with this loader. A different card can change it.
The MAC used by the original Armbian system can therefore be different.

Look for `bpi-m4` in your router's DHCP client list.
You can also run this command on a computer on the same local network:

```bash
ip neigh
```

Example output with fictional addresses:

```text
192.0.2.10 dev wlan0 lladdr 02:00:00:00:00:10 REACHABLE
192.0.2.20 dev wlan0 INCOMPLETE
192.0.2.1 dev wlan0 lladdr 02:00:00:00:00:01 STALE
```

Match `lladdr` to the board's current Ethernet MAC.
In this example, `02:00:00:00:00:10` has IP `192.0.2.10`.
`INCOMPLETE` means that no MAC was learned for that address.
The list is a local cache. It does not show every device on the network.

If you use the board's UART root terminal, get its current MAC and IP with:

```bash
nmcli -f GENERAL.HWADDR,IP4.ADDRESS device show end0
```

Use the current IP in place of `BOARD_IP`:

```bash
ssh fedora@BOARD_IP
```

The image uses SSH key login. UART at 115200 baud, 8N1 also gives a root terminal.

Please report whether the board boots and SSH connects. Include any error message.
For later updates, use the
[kernel update guide](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/docs/KERNEL-UPDATES.md).
To restore the exact SPI image saved before this update, use the
[saved-stage restoration guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/SPI-INSTALL.md#restore-the-exact-original-from-a-stage).
If no saved stage is available, use the
[BPI-SINOVOIP loader restoration guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/SPI-INSTALL.md#download-and-restore-the-bpi-sinovoip-loader).
After BPI-SINOVOIP loader restoration, use its matching Linux 4.9 or Armbian 5.9 SD card.
