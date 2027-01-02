include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-euicc
PKG_VERSION:=1.1
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-only Apache-2.0

include $(INCLUDE_DIR)/package.mk

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Package/luci-app-euicc
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=eUICC card manager for Soyealink Dorado
  DEPENDS:=+lpac +udx-cellular +luci-theme-hairline +libubus +libubox +libblobmsg-json +libjson-c
endef

define Build/Compile
	$(TARGET_CC) $(TARGET_CFLAGS) $(TARGET_CPPFLAGS) -Wall -Wextra $(TARGET_LDFLAGS) -o $(PKG_BUILD_DIR)/dorado.euicc $(CURDIR)/src/dorado-euicc.c -ljson-c -lubus -lubox -lblobmsg_json -lm
endef

define Package/luci-app-euicc/install
	$(CP) ./root/. $(1)/
	$(INSTALL_DIR) $(1)/usr/libexec/rpcd
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/dorado.euicc $(1)/usr/libexec/rpcd/
endef

# A factory plugin somebody removed stays removed after a system upgrade
# (luci-app-sy108-system reads the list on the first start).
define Package/luci-app-euicc/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	mkdir -p /etc/dorado/removed-plugins
	touch /etc/dorado/removed-plugins/luci-app-euicc
	rm -rf /var/run/dorado-euicc
}
exit 0
endef

define Package/luci-app-euicc/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /etc/dorado/removed-plugins/luci-app-euicc
	/etc/init.d/rpcd reload
}
exit 0
endef

$(eval $(call BuildPackage,luci-app-euicc))
