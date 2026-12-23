import { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  buildDownloadUrl,
  downloadAndInstallApk,
  openReleaseInBrowser,
  type DownloadProgress,
  type ReleaseCheckResult,
} from '../services/githubUpdater';

interface UpdateModalProps {
  visible: boolean;
  release: ReleaseCheckResult | null;
  onClose: () => void;
  mirrorPrefix?: string;
  onMirrorPrefixChange?: (prefix: string) => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function UpdateModal({
  visible,
  release,
  onClose,
  mirrorPrefix = '',
  onMirrorPrefixChange,
}: UpdateModalProps) {
  const [mirror, setMirror] = useState(mirrorPrefix);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const installing = useRef(false);

  useEffect(() => setMirror(mirrorPrefix), [mirrorPrefix]);
  useEffect(() => {
    if (visible) {
      setNotice('');
      setError('');
      setProgress(null);
    }
  }, [visible, release?.latestVersion]);

  const asset = release?.apkAsset;
  const canDownload = Boolean(release?.hasUpdate && asset);
  const releaseDate = release?.publishedAt ? new Date(release.publishedAt) : null;
  const publishedAt = releaseDate && Number.isFinite(releaseDate.getTime())
    ? releaseDate.toLocaleDateString('zh-CN')
    : '未提供';
  const totalBytes = progress?.totalBytes || asset?.sizeBytes || 0;
  const percent = progress && totalBytes > 0
    ? Math.min(100, Math.floor(progress.totalBytes > 0
      ? progress.percent
      : (progress.downloadedBytes / totalBytes) * 100))
    : 0;

  async function install() {
    if (!asset || !canDownload || installing.current) return;
    installing.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    setProgress({ downloadedBytes: 0, totalBytes: asset.sizeBytes, percent: 0 });
    try {
      await downloadAndInstallApk(asset.downloadUrl, asset.name, setProgress, { mirrorPrefix: mirror });
      setNotice('已打开 Android 安装器，请按系统提示确认安装。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '安装失败，请使用「浏览器打开下载」。');
    } finally {
      installing.current = false;
      setBusy(false);
    }
  }

  async function openInBrowser() {
    setError('');
    try {
      if (canDownload && asset) {
        await openReleaseInBrowser(buildDownloadUrl(asset.downloadUrl, mirror));
      } else if (release?.htmlUrl) {
        await openReleaseInBrowser(release.htmlUrl);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法打开浏览器。');
    }
  }

  function close() {
    if (!installing.current) onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.overlay}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.title}>
            {release?.hasUpdate ? '发现新版本' : '应用更新'}
          </Text>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {release ? (
              <>
                <Text style={styles.text}>当前版本 {release.currentVersion}　最新版本 {release.latestVersion}</Text>
                <Text style={styles.secondary}>发布时间 {publishedAt}</Text>
                {!release.hasUpdate && <Text style={styles.text}>当前版本已是最新。</Text>}
                <Text accessibilityRole="header" style={styles.label}>更新日志</Text>
                <Text selectable style={styles.text}>{release.releaseNotes.trim() || '暂无更新日志。'}</Text>
                {asset ? (
                  <Text style={styles.secondary}>APK 大小 {asset.sizeBytes > 0 ? formatMb(asset.sizeBytes) : '未知'}</Text>
                ) : (
                  <Text style={styles.secondary}>此版本暂无 APK 附件。</Text>
                )}
                {canDownload && (
                  <>
                    <Text style={styles.label}>下载镜像前缀（选填）</Text>
                    <TextInput
                      accessibilityLabel="下载镜像前缀"
                      style={styles.input}
                      value={mirror}
                      editable={!busy}
                      placeholder="留空直连 GitHub"
                      placeholderTextColor="#B2C1B1"
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      onChangeText={(value) => {
                        setMirror(value);
                        onMirrorPrefixChange?.(value);
                      }}
                    />
                    {Platform.OS === 'android' && (
                      <Text style={styles.secondary}>
                        Android 若提示需要授权，请在「安装未知应用」中为 FitLog 开启「允许来自此来源」，再继续安装。浏览器下载时，请按系统提示授权对应的应用。
                      </Text>
                    )}
                  </>
                )}
              </>
            ) : (
              <Text style={styles.text}>暂无可显示的版本信息。</Text>
            )}
          </ScrollView>
          <View style={styles.status}>
            {progress && (
              <>
                <View
                  style={styles.track}
                  accessibilityRole="progressbar"
                  accessibilityLabel="APK 下载进度"
                  accessibilityValue={totalBytes > 0 ? { min: 0, max: 100, now: percent } : { text: '总大小未知' }}
                >
                  <View style={[styles.fill, { width: `${percent}%` }]} />
                </View>
                <Text style={styles.secondary}>
                  {formatMb(progress.downloadedBytes)} / {totalBytes > 0 ? `${formatMb(totalBytes)} · ${percent}%` : '总大小未知'}
                </Text>
              </>
            )}
            {!!notice && <Text accessibilityLiveRegion="polite" style={styles.text}>{notice}</Text>}
            {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
          </View>
          <View style={styles.actions}>
            {canDownload && (
              <Pressable accessibilityRole="button" disabled={busy} onPress={install} style={[styles.primary, busy && styles.disabled]}>
                <Text style={styles.primaryText}>
                  {busy ? (percent === 100 ? '正在打开系统安装器…' : '正在下载…') : '立即下载安装'}
                </Text>
              </Pressable>
            )}
            {(canDownload || release?.htmlUrl) && (
              <Pressable accessibilityRole="button" disabled={busy} onPress={openInBrowser} style={[styles.secondaryButton, busy && styles.disabled]}>
                <Text style={styles.buttonText}>{canDownload ? '浏览器打开下载' : '在浏览器查看发布页'}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" disabled={busy} onPress={close} style={[styles.secondaryButton, busy && styles.disabled]}>
              <Text style={styles.buttonText}>关闭</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default UpdateModal;

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0, 0, 0, 0.54)' },
  dialog: { width: '100%', maxWidth: 480, maxHeight: '90%', padding: 20, borderRadius: 16, backgroundColor: '#191F1A' },
  title: { fontSize: 22, fontWeight: '700', color: '#F0F6EF', marginBottom: 14 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 8 },
  text: { color: '#F0F6EF', fontSize: 15, lineHeight: 22 },
  secondary: { color: '#B2C1B1', fontSize: 14, lineHeight: 20 },
  label: { color: '#F0F6EF', fontSize: 15, fontWeight: '600', marginTop: 8 },
  input: { minHeight: 48, borderWidth: 1, borderColor: '#627162', borderRadius: 8, paddingHorizontal: 12, color: '#F0F6EF', backgroundColor: '#101411' },
  status: { gap: 8 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: '#374337', marginTop: 8 },
  fill: { height: '100%', backgroundColor: '#D0FA65' },
  error: { color: '#FFC67D', fontSize: 14, lineHeight: 20 },
  actions: { gap: 6, marginTop: 16 },
  primary: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: '#D0FA65' },
  primaryText: { color: '#1C280F', fontSize: 15, fontWeight: '700' },
  secondaryButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  buttonText: { color: '#D0FA65', fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
