include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-esim
PKG_VERSION:=1.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-only Apache-2.0

include $(INCLUDE_DIR)/package.mk

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Package/luci-app-esim
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=eSIM card manager for Soyealink Dorado
  DEPENDS:=+lpac +udx-cellular +luci-theme-hairline +libubus +libubox +libblobmsg-json +libjson-c
endef

define Build/Compile
	$(TARGET_CC) $(TARGET_CFLAGS) $(TARGET_CPPFLAGS) -Wall -Wextra $(TARGET_LDFLAGS) -o $(PKG_BUILD_DIR)/dorado.esim $(CURDIR)/src/dorado-esim.c -ljson-c -lubus -lubox -lblobmsg_json -lm
endef

define Package/luci-app-esim/install
	$(CP) ./root/. $(1)/
	$(INSTALL_DIR) $(1)/usr/libexec/rpcd
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/dorado.esim $(1)/usr/libexec/rpcd/
endef

# A factory plugin somebody removed stays removed after a system upgrade
# (luci-app-sy108-system reads the list on the first start).
define Package/luci-app-esim/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	mkdir -p /etc/dorado/removed-plugins
	touch /etc/dorado/removed-plugins/luci-app-esim
	rm -rf /var/run/dorado-esim
}
exit 0
endef

define Package/luci-app-esim/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /etc/dorado/removed-plugins/luci-app-esim
	/etc/init.d/rpcd reload
}
exit 0
endef

$(eval $(call BuildPackage,luci-app-esim))
