include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-gg
PKG_VERSION:=2
PKG_RELEASE:=4
PKG_LICENSE:=GPL-2.0-only
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-gg
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Dorado giffgaff data keepalive
  DEPENDS:=+luci-theme-hairline +udx-cellular +curl +ca-bundle +jsonfilter +nftables-json +rpcd
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Build/Compile
endef

define Package/luci-app-gg/install
	$(CP) ./root/. $(1)/
	$(INSTALL_BIN) ./root/usr/libexec/rpcd/dorado.gg $(1)/usr/libexec/rpcd/
	$(INSTALL_BIN) ./root/etc/init.d/gg-restore $(1)/etc/init.d/
endef

define Package/luci-app-gg/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	/etc/init.d/gg-restore enable || exit 1
	/etc/init.d/rpcd reload
}
exit 0
endef

$(eval $(call BuildPackage,luci-app-gg))
