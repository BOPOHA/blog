---
layout: post
title: "Upgrade the original Banana Pi M4 to Fedora 45"
date: 2026-12-01T00:29:38+01:00
description: "Use the recommended USB method to install BOPOHA SPI from a Fedora computer, then write an SD card and start Fedora 45."
tags: [linux, fedora, banana-pi, bpi-m4, spi]
draft: false
---

This guide upgrades the original Banana Pi M4 with RTD1395 and **2 GiB RAM**.
**Recommended: use the [SPI USB installation guide]({{< relref "2026-12-02-bpi-m4-spi-usb-recovery.md" >}}).**
Prepare and program SPI from a Fedora laptop or desktop computer.
The board does not need to boot U-Boot or Linux first.
After the USB installation, continue at [step 3](#3-write-the-fedora-sd-card)
below to prepare the Fedora SD card.

Choose the SPI installation method before you start:

| Available access | SPI procedure | Factory settings |
| --- | --- | --- |
| Fedora laptop or desktop with USB access to the board | **Recommended:** use the [SPI USB installation guide]({{< relref "2026-12-02-bpi-m4-spi-usb-recovery.md" >}}), then continue at step 3 below. | Erased by a public-file install. A board backup is not required. |
| Linux on the board with the complete NOR MTD device | Alternative: use steps 1 and 2 below. | Retained. A complete backup is saved before the write. |

The USB procedure uses CLI 1.1.2 or later, SW2 at 1, and UBOOT KEY held
during power-on. It does not require UART, an SD card, or Linux on the board.
A Fedora computer prepares the latest image and programs SPI through USB.

Steps 1 and 2 describe the alternative Linux MTD method.
They require 64-bit Armbian or Ubuntu on the original SD card.
Linux must expose the complete 16 MiB boot NOR through MTD.
The commands use `/dev/mtd0` after its mapping is confirmed.

The original BPI-SINOVOIP setup uses a U-Boot in SPI and a second U-Boot on SD.
It uses Linux 4.9, or Linux 5.9 with Armbian.
BOPOHA SPI uses one U-Boot to load Linux and initramfs from SD.
The new SD card runs Fedora 45 with the BOPOHA Linux 7.x kernel.
Both boot paths still use the board's original early boot components.

COPR compiles BOPOHA U-Boot from source. The firmware RPM contains that loader,
not a complete SPI chip image. The build does not use prebuilt BPI-SINOVOIP boot binaries.
For the Linux MTD method, the updater reads SPI on the board.
It retains boot code, DDR memory records, the First Stage Boot Loader (FSBL),
and factory data.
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
apt-get install -y --no-install-recommends \
  ca-certificates curl dnf dnf-plugins-core rpm rpm2cpio cpio
```

## 2. Download, extract, and update SPI

Run each block in the same board root terminal. DNF downloads Fedora RPMs;
it does not install them on Armbian or Ubuntu. Use tools version 2.2 or later.
This version checks U-Boot code, SHA256 padding, and digest before a SPI write.
Versions 2.1 and earlier must not be used for BPI-SINOVOIP loader restoration.

Download the latest published firmware and tools together. This command uses
COPR metadata and works with DNF4 or DNF5 and the download plugin:

```bash
set -e
upgrade_dir="$(mktemp -d /root/bpi-m4-upgrade.XXXXXX)"
mkdir "$upgrade_dir/rpms" "$upgrade_dir/rpmdb" "$upgrade_dir/root"
copr_url='https://download.copr.fedorainfracloud.org/results/vorona/bpi-m4'
dnf --releasever=45 --forcearch=aarch64 --refresh \
  --repofrompath="bpi-m4,$copr_url/fedora-45-aarch64" --repo=bpi-m4 \
  download --arch=aarch64 --destdir "$upgrade_dir/rpms" \
  bpi-m4-spi bpi-m4-spi-tools
curl -fL "$copr_url/pubkey.gpg" -o "$upgrade_dir/copr-key.gpg"
rpm --dbpath "$upgrade_dir/rpmdb" --import "$upgrade_dir/copr-key.gpg"
set -- "$upgrade_dir/rpms"/bpi-m4-spi-*.aarch64.rpm
[ "$#" -eq 2 ]
for spi_rpm do
  rpmkeys --dbpath "$upgrade_dir/rpmdb" --checksig "$spi_rpm"
done
sha256sum "$@" > "$upgrade_dir/RPM-SHA256SUMS"
```

Require signatures and digests to report `OK` for both RPMs.
Stop on `NOKEY` or a failed check. The key database is in the work directory;
the import does not change the system RPM database.
Do not add `--resolve`: Fedora runtime dependencies are not needed for extraction.

Extract the checked RPMs and check the installed file manifests:

```bash
for spi_rpm do
  rpm2cpio "$spi_rpm" > "$upgrade_dir/package.cpio"
  (cd "$upgrade_dir/root" && cpio -idm --quiet < "$upgrade_dir/package.cpio")
done
(cd "$upgrade_dir/root" &&
  sha256sum --check --strict usr/lib/bpi-m4/spi/SHA256SUMS \
    usr/share/bpi-m4-spi-tools/SHA256SUMS)
spi_tool="$upgrade_dir/root/usr/bin/bpi-m4-spi"
"$spi_tool" --version
```

Require every checksum to report `OK` and tools version 2.2 or later.
The executable finds the firmware in the extracted root.
Keep the RPMs, saved hashes, and extracted `build-info` files to identify the versions used.

Confirm that `/dev/mtd0` is the complete boot NOR before you use it:

```bash
cat /proc/mtd
readlink -f /sys/class/mtd/mtd0
cat /sys/class/mtd/mtd0/type /sys/class/mtd/mtd0/size \
  /sys/class/mtd/mtd0/erasesize /sys/class/mtd/mtd0/writesize
```

Require NOR on the boot SFC at `0x9801a800`, capacity 16,777,216 bytes,
writesize 1, and an erase size of 4–64 KiB in powers of two.
If the whole-chip node has another number, use that node below.
Do not use an MTD partition, `/dev/mtdblock*`, SD, or eMMC.

Prepare the update. This reads SPI twice and saves the original image.
It does not erase or program the chip:

```bash
spi_mtd=/dev/mtd0
"$spi_tool" inspect "$spi_mtd"
"$spi_tool" prepare 2 "$upgrade_dir/update" "$spi_mtd"
(cd "$upgrade_dir/update/stage" && sha256sum --check --strict SHA256SUMS)
```

Copy the complete private `update/` directory to another device and check its
copied `stage/SHA256SUMS` there. Do this before the write.
The stage contains `ORIGINAL.BIN`, `TARGET.BIN`, and the checksums.

Apply the checked stage:

```bash
"$spi_tool" apply "$upgrade_dir/update/stage" "$spi_mtd"
```

Wait for `Complete 16777216-byte target verified. No reboot performed.`
If a command fails, stop and keep the board powered on.
After verification, shut down Linux:

```bash
poweroff
```

Keep the original card and the private `update/` directory for recovery.
If Linux has no complete NOR MTD device, use the
[USB installation post]({{< relref "2026-12-02-bpi-m4-spi-usb-recovery.md" >}}).
Its public-file image erases factory settings. To preserve those settings,
use a saved complete image or the
[UART capture guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/RECOVERY.md).
Do not apply the Linux commands to a partial MTD device.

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

`make flash` builds a missing image from Fedora and COPR RPMs, then writes
the card. It reuses an existing nonempty image. To change the image
configuration, use a new image path or remove the old generated image first.
Wait for successful command completion before removing the card.

For an optional readback check, run manually with the same device:

```bash
sudo cmp -n "$(stat -c %s out/fedora-bpi-m4.img)" out/fedora-bpi-m4.img /dev/sdX
```

A zero exit status means that the written image bytes match.

## 4. Start Fedora

Disconnect power from the board. Replace the original SD card with the new Fedora card.
Keep SW2 at 0. Connect Ethernet. Disconnect the USB data cable and reconnect board power
without holding a key. Use SSH to check Linux boot. UART at 115200 baud,
8N1 is optional for boot messages and a root terminal.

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
nmcli device status
nmcli -f GENERAL.HWADDR,IP4.ADDRESS device show BOARD_INTERFACE
```

Replace `BOARD_INTERFACE` with the Ethernet interface from `nmcli device status`.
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
