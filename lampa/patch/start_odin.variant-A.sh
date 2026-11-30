#!/bin/sh

# Equivalent to "cd $(dirname $0)." Works also on platforms that don't have the
# dirname command.
script_dir="${0%/*}"
cd "${script_dir:-/}"

#For hisense gsthsplayer env setup;
export GST_PLUGIN_PATH_1_0="/opt/mmlib/"
export GST_PLUGIN_SCANNER="$GST_PLUGIN_PATH_1_0/bin/gst-plugin-scanner"
export XDG_CACHE_HOME="/var/local/webengine"

#For hisense gsthsplayer debug;
#export USE_TEST_URL="http://download.tsi.telecom-paristech.fr/gpac/dataset/dash/uhd/dashevc-main-2s/dashevc-main-2s-p60.mpd"
#export GST_DEBUG=*:3,qtdemux:3,fludash*:5,*essink:5,
#export GST_DEBUG_NO_COLOR=1
#export SSL_VERIFY_DISABLED=YES
#export ENABLE_MSTREAMER_LOG=1
#export GST_DUMP_VIDEO_ES=YES

#For uva debug;
#export UVA_TRACE_WRITEDATA=YES
#export UVA_TRACE_PEEKDATA=YES
#export UVA_DUMP_ES_DATA=YES

#Note: we must keep mstar libs to the end:
LD_LIBRARY_PATH=$LD_LIBRARY_PATH:/vendor/lib:/mslib:/opt/mmlib
LD_LIBRARY_PATH=/basic:/basic/lib:$LD_LIBRARY_PATH
LD_LIBRARY_PATH=/vendor/lib/appipc:/vendor/lib/utopia:/vendor/lib/utopia/mi_ipc_client:$LD_LIBRARY_PATH

#For customized & Odin libs and fontconfig
#Note: we should keep those library paths at front,
# so we can override the system default libs
LD_LIBRARY_PATH=/usr/local/lib:$LD_LIBRARY_PATH
LD_LIBRARY_PATH=$WEBENGINE_LIB_DIR:$LD_LIBRARY_PATH
LD_LIBRARY_PATH=$ODIN_LIB_DIR:$LD_LIBRARY_PATH
LD_LIBRARY_PATH=$ODIN_3RD_DIR:$LD_LIBRARY_PATH
LD_LIBRARY_PATH=$ODIN_3RD_DIR/nss:$LD_LIBRARY_PATH

export LD_LIBRARY_PATH=$LD_LIBRARY_PATH

testOpAppRemove() {
    default_opapp="${OPAPP_DIR}"
    default_opapp_bak="${OPAPP_DIR}.bak"

    if [[ -L "${default_opapp}" && -d "${default_opapp_bak}" ]]; then
        rm "${default_opapp}"
        mv "${default_opapp_bak}" "${default_opapp}"
        echo "${OPAPP_DIR} recovered from usb sideloading link"
    fi
}

OPAPP_DIR=/APPS/opapp

testOpAppRemove

if [ ! -d $OPAPP_DIR ]; then
    mkdir -p $OPAPP_DIR
    mkdir -p $OPAPP_DIR/application_install
    mkdir -p $OPAPP_DIR/application_backup
fi

export UVA_BACKEND_IMPLS="$ODIN_LIB_DIR/liboipf.so"
export ODIN_UVA_BROADCAST_BACKEND="$ODIN_LIB_DIR/liboipf.so"
export ODIN_UVA_OOIF_BACKEND="$ODIN_LIB_DIR/liboipf.so"
export ODIN_UVA_BACKEND_LOADER="$ODIN_LIB_DIR/libhisense-uva-backend-odin.so"
export ODIN_UVA_DRM_LIB="$ODIN_LIB_DIR/libhisense-drm-backend-odin.so"
export HBBTV_MODULE_LIB="$ODIN_LIB_DIR/libhbbtv.so"
export HBBTV_PLUGIN_LIB="$ODIN_LIB_DIR/libhbbtv_plugin.so"

#modify for dsmcc temporary
export ODIN_UVA_DSMCC_LIB="$ODIN_LIB_DIR/libdsmcc_adaptor.so"
mkdir -p /tmp/oc
export DSMCC_MOUNT_POINT=/tmp/oc

export ODIN_USER_SCRIPT_ROOT="$ODIN_HOME/userjs/"
export ODIN_SCRIPT_ROOT="$ODIN_RES_DIR/odinjs/"
export ODIN_VOICE_SCRIPT_PATH="$ODIN_RES_DIR/voicejs/"
export ODIN_AD_BLOCKER_LIB="$ODIN_LIB_DIR/libad_blocker.so"
export HBBTV_CLIENT_CERT_ROOT="$ODIN_RES_DIR/certficates/"


#update the url_filter_file
export SRC_URL_FILTER_JSON_FILE="$WEBENGINE_RES_DIR/odin_home/url-filter.json"
export DST_URL_FILTER_JSON_FILE="$ODIN_HOME/url-filter.json"

get_version_num() {
  file="$1"
  [ -f "$file" ] || { echo 0; return; }
  sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\{0,1\}\([0-9][0-9]*\(\.[0-9][0-9]*\)\{0,1\}\)"\{0,1\}.*/\1/p' "$file" | sed -n '1p'
}

has_version_field() {
  file="$1"
  [ -f "$file" ] || return 1
  grep -q '"version"[[:space:]]*:' "$file"
}

version_gt() {
  awk -v a="$1" -v b="$2" 'BEGIN { exit((a+0 > b+0) ? 0 : 1) }'
}

if [ ! -f "$SRC_URL_FILTER_JSON_FILE" ]; then
  echo "[url-filter] src file is not exist"
else
  src_ver="$(get_version_num "$SRC_URL_FILTER_JSON_FILE")"
  dst_ver="$(get_version_num "$DST_URL_FILTER_JSON_FILE")"

  if [ ! -n "$src_ver" ]; then
    echo "here"
  else
    if [ ! -f "$DST_URL_FILTER_JSON_FILE" ]; then
        cp -f "$SRC_URL_FILTER_JSON_FILE" "$DST_URL_FILTER_JSON_FILE"
    elif ! has_version_field "$DST_URL_FILTER_JSON_FILE"; then
        # the dst do not have version, default cover.
        cp -f "$SRC_URL_FILTER_JSON_FILE" "$DST_URL_FILTER_JSON_FILE"
    elif [ -n "$src_ver" ] && [ -n "$dst_ver" ] && version_gt "$src_ver" "$dst_ver"; then
        cp -f "$SRC_URL_FILTER_JSON_FILE" "$DST_URL_FILTER_JSON_FILE"
    fi
  fi
fi


#cursor images
export CURSOR_RESOURCE_DIR="$WEBENGINE_RES_DIR/resources/cursors"

# The external memory limit to start gc, default 64Mb
# 64*1024*1024
export GC_LIMIT=67108864

# The external memory limit to start full gc default 128Mb
# 96*1024*1024
export GC_FORCE_LIMIT=100663296

# 400*1024 KB
export HBBTV_PROC_MEM_LIMIT=409600

export FRAMEBUFFER="/dev/fb0"

#add dfb env
export DFBHOME=/mtd_apexe/board/etc/mp
export DFBLIBS=/mtd_apexe/board/lib/dfb/directfb-1.7-5
export DFB_LAYER=0
export DFB_MOUSE_LAYER=1

export ODIN_PLUGIN_CONFIG="$ODIN_RES_DIR/plugin.config"
export OPAPP_SUPPORTED="true"
export OPAPP_STORAGE_PATH="/APPS/opapp"
export OPAPP_MOUNT_POINT="/APPS/opapp"

export TIMERLIST_DB_PATH="/var/local/timerlist.db3"
export GRANARY_DB_PATH="/var/run/granary.db3"
export FREELY_DB_PATH="/var/tvservice/FVP_DB_V1.3.db"
export DVBI_DB_PATH="/var/tvservice/DVBIservicelist.db"

export TEST_FQDN_PATH="/APPS/hisenseUI_applications/UI/test_fqdn"

export ODIN_CHILD_PROCESS="$WEBENGINE_BIN_DIR/browser"

#For load TTS backend library
export ODIN_UVA_TTS_BACKEND="$ODIN_LIB_DIR/libtts_backend.so"

OPTIONS=""

export GPU_PROCESS_TYPE=browser

export DTV_PTS_OFFSET_US=210

export DTV_TIMELINE_PTS_OFFSET_US=-2200

export BROWSER_PROCESS=1

OPTIONS="$OPTIONS --config-file=$WEBENGINE_RES_DIR/browser_p1.config"
OPTIONS="$OPTIONS --hw-gles"
OPTIONS="$OPTIONS --enable-features=MemoryCoordinator,TurnOffStreamingMediaCachingAlways,MemoryPressureBasedSourceBufferGC"
OPTIONS="$OPTIONS --memory-pressure-thresholds-mb=200,450"
OPTIONS="$OPTIONS --dfb:cursor"
OPTIONS="$OPTIONS --no-sandbox"
OPTIONS="$OPTIONS --force-gpu-mem-available-mb=128"
OPTIONS="$OPTIONS --autoplay-policy=no-user-gesture-required"
OPTIONS="$OPTIONS --disable-in-process-stack-traces"
OPTIONS="$OPTIONS --allow-file-access-from-files"
OPTIONS="$OPTIONS --disable-es3-gl-context"
OPTIONS="$OPTIONS --resources-dir-path=$ODIN_RES_DIR"
OPTIONS="$OPTIONS --cache-path=$ODIN_HOME"
OPTIONS="$OPTIONS --locales-dir-path=/opt/webengine/resources/locales"
OPTIONS="$OPTIONS --enable-gpu-rasterization"
OPTIONS="$OPTIONS --disable-gpu-sandbox"
OPTIONS="$OPTIONS --source-buffer-memory-limit-mb=160,10"
OPTIONS="$OPTIONS --override-low-memory-device-threshold-mb=1600"
OPTIONS="$OPTIONS --in-process-gpu"
OPTIONS="$OPTIONS --use-zoom-for-viewport-resolution"
OPTIONS="$OPTIONS --native-window-size-width-height=1920,1080"
OPTIONS="$OPTIONS --ppapi-in-process"
OPTIONS="$OPTIONS --disable-features=BlockInsecurePrivateNetworkRequests,MediaCapabilitiesQueryGpuFactories"
OPTIONS="$OPTIONS --enable-precise-memory-info"
OPTIONS="$OPTIONS --enable-show-prompt-page-if-memory-high"
OPTIONS="$OPTIONS --enable-preload-disney-logo"
OPTIONS="$OPTIONS --enable-log-report"
OPTIONS="$OPTIONS --v8-for-nps=player-ovp.vidaahub.com&&app-vidaahisense.pluto.tv"
OPTIONS="$OPTIONS --log-report-memory-threshold=gpu_kb:409600,v8_mb:300,total_mb:900,renderProcess_mb:800"
OPTIONS="$OPTIONS --v8-memory-report"
OPTIONS="$OPTIONS --alsa-input-device=hw:Loopback,1"
# alsa device configuration
ALSA_DEVICE_NAMES="sharespeakout"
#only use sharespeakout node
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;default"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;plug:avsspeakout"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,0"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,1"  //only for TTS
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,2"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,3"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,4"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,5"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,6"
#ALSA_DEVICE_NAMES="$ALSA_DEVICE_NAMES;hw:0,7"
OPTIONS="$OPTIONS --alsa-output-device=$ALSA_DEVICE_NAMES"

export ENABLE_COREDUMP=0
exec $WEBENGINE_BIN_DIR/browser $OPTIONS --js-flags="--expose-gc --always_compact" "$@"
