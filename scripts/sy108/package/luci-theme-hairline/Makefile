include $(TOPDIR)/rules.mk

PKG_NAME:=luci-theme-hairline
PKG_VERSION:=1.0
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
PKG_LICENSE_FILES:=LICENSE
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Package/luci-theme-hairline
  SECTION:=luci
  CATEGORY:=LuCI
  TITLE:=Hairline web UI for Soyealink Dorado
  DEPENDS:=+luci-app-udx +luci-app-sy108-system +luci-mod-network +luci-mod-status +luci-mod-system +luci-app-firewall +python3
endef

define Build/Compile
endef

define Package/luci-theme-hairline/install
	$(CP) ./root/. $(1)/
endef

$(eval $(call BuildPackage,luci-theme-hairline))
