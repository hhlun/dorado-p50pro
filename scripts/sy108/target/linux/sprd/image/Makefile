# SPDX-License-Identifier: GPL-2.0-only
include $(TOPDIR)/rules.mk
include $(INCLUDE_DIR)/image.mk
DTC_FLAGS := $(filter-out -Wno-graph_child_address,$(DTC_FLAGS))

SY108_CAPSULE := $(STAGING_DIR_HOST)/share/sy108-image/tools/image/capsule.py
define Image/Prepare
	$(LN) /var/run $(TARGET_DIR)/run
	$(if $(CONFIG_SY108_RECOVERY),$(INSTALL_BIN) $(GENERIC_PLATFORM_DIR)/other-files/init $(TARGET_DIR)/init)
	# Factory plugins can be put back after they were removed.
	$(if $(CONFIG_PACKAGE_luci-app-euicc),$(INSTALL_DIR) $(TARGET_DIR)/usr/share/dorado/plugins && $(INSTALL_DATA) $(PACKAGE_DIR_ALL)/luci-app-euicc-*.apk $(TARGET_DIR)/usr/share/dorado/plugins/)
	# Nobody publishes packages for cortex-a55. Those for cortex-a53 run on it as they are;
	# there are none for this target, and no video feed.
	if [ -f $(TARGET_DIR)/etc/apk/repositories.d/distfeeds.list ]; then \
		$(SED) 's|/aarch64_cortex-a55/|/aarch64_cortex-a53/|; \|/targets/|d; \|/video/|d' $(TARGET_DIR)/etc/apk/repositories.d/distfeeds.list; \
		grep -qx aarch64_cortex-a53 $(TARGET_DIR)/etc/apk/arch || echo aarch64_cortex-a53 >> $(TARGET_DIR)/etc/apk/arch; \
	fi
endef
define Build/sy108-capsule
	python3 $(SY108_CAPSULE) \
		--image $@ --dtb $(KDIR)/image-udx710-sy108.dtb \
		--target openwrt --output $@.capsule
	mv $@.capsule $@
endef

define Device/sy108
  DEVICE_VENDOR := Soyealink
  DEVICE_MODEL := Dorado
  DEVICE_DTS := sprd/udx710-sy108
  # Transition: v26-v28 systems and Recovery still identify as sprd,sy108.
  SUPPORTED_DEVICES := soyealink,dorado sprd,sy108
  KERNEL := kernel-bin | sy108-capsule
  KERNEL_INITRAMFS := kernel-bin
  KERNEL_INSTALL := 1
  KERNEL_NAME := Image
  IMAGES := rootfs.squashfs sysupgrade.bin
  IMAGE/rootfs.squashfs := append-rootfs
  IMAGE/sysupgrade.bin := sysupgrade-tar | append-metadata
  DEVICE_PACKAGES := udx-usb udx-runtime udx-upgrade
  ifeq ($(CONFIG_SY108_RECOVERY),y)
    DEVICE_DTS := sprd/udx710-sy108-recovery
    KERNEL := kernel-bin
    IMAGES :=
  endif
endef
TARGET_DEVICES += sy108
$(eval $(call BuildImage))
