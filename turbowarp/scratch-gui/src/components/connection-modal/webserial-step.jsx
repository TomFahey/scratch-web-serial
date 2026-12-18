import PropTypes from 'prop-types';
import React from 'react';
import Box from '../box/box.jsx';
import styles from './connection-modal.css';

const flasher = require('../../lib/webserial-flasher.js');

const BOARD_FIRMWARE_IDS = {
    microbit: ['microbit'],
    microbit2: ['microbit'],
    esp32: ['esp32', 'esp32s3', 'esp32c3'],
    pico: ['pico', 'picow', 'pico2']
};

class WebSerialStep extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            firmwares: [],
            selectedId: '',
            flashing: false,
            flashProgress: 0,
            flashStatus: '',
            flashError: ''
        };
        this.handleFlash = this.handleFlash.bind(this);
        this.handleDownload = this.handleDownload.bind(this);
        this.handleTargetChange = this.handleTargetChange.bind(this);
    }

    componentDidMount () {
        this._mounted = true;
        this.loadManifest();
    }

    componentWillUnmount () {
        this._mounted = false;
    }

    async loadManifest () {
        const allowedIds = BOARD_FIRMWARE_IDS[this.props.extensionId] || [];
        try {
            const resp = await fetch('./firmware/manifest.json');
            if (!resp.ok) return;
            const manifest = await resp.json();
            const list = (manifest.firmwares || []).filter(f => allowedIds.includes(f.id));
            if (this._mounted && list.length > 0) {
                this.setState({
                    firmwares: list,
                    selectedId: list[0].id
                });
            }
        } catch (_) {
            // Manifest unavailable
        }
    }

    handleTargetChange (e) {
        this.setState({selectedId: e.target.value, flashError: '', flashStatus: ''});
    }

    getSelectedFirmware () {
        return this.state.firmwares.find(f => f.id === this.state.selectedId) || this.state.firmwares[0] || null;
    }

    async handleFlash () {
        const fw = this.getSelectedFirmware();
        if (!fw) return;

        this.setState({flashing: true, flashProgress: 2, flashStatus: `Downloading ${fw.file}...`, flashError: ''});
        try {
            const resp = await fetch(`./firmware/${fw.file}`);
            if (!resp.ok) throw new Error(`Could not fetch firmware file (${fw.file})`);

            const onProgress = (pct, stage) => {
                if (this._mounted) {
                    this.setState({flashProgress: pct, flashStatus: stage});
                }
            };

            if (fw.method === 'webusb') {
                const hex = await resp.text();
                await flasher.flashHexViaWebUSB(hex, onProgress);
            } else if (fw.method === 'esptool') {
                const bytes = new Uint8Array(await resp.arrayBuffer());
                await flasher.flashEsp32ViaWebSerial(bytes, fw.offset || 0, onProgress);
            } else if (fw.method === 'uf2') {
                const bytes = new Uint8Array(await resp.arrayBuffer());
                await flasher.flashPicoUf2ToDrive(bytes, fw.file, onProgress);
            }
        } catch (err) {
            if (this._mounted) {
                this.setState({flashError: err.message || String(err), flashStatus: ''});
            }
        } finally {
            if (this._mounted) {
                this.setState({flashing: false});
            }
        }
    }

    async handleDownload () {
        const fw = this.getSelectedFirmware();
        if (!fw) return;
        try {
            const resp = await fetch(`./firmware/${fw.file}`);
            if (!resp.ok) throw new Error(`Could not download ${fw.file}`);
            const bytes = new Uint8Array(await resp.arrayBuffer());
            flasher.downloadBinaryFile(bytes, fw.file);
            if (this._mounted) {
                this.setState({flashStatus: `Downloaded ${fw.file}.`, flashError: ''});
            }
        } catch (err) {
            if (this._mounted) {
                this.setState({flashError: err.message || String(err)});
            }
        }
    }

    render () {
        const hasSerial = flasher.isWebSerialSupported();
        const fw = this.getSelectedFirmware();
        const err = this.props.lastError;
        const isConnecting = this.props.isConnecting;

        return (
            <Box className={styles.body}>
                <Box
                    className={styles.activityArea}
                    style={{
                        flexDirection: 'column',
                        gap: '12px',
                        padding: '16px 20px',
                        height: 'auto',
                        minHeight: '220px'
                    }}
                >
                    {!hasSerial ? (
                        <div style={{
                            background: '#fef3c7',
                            color: '#92400e',
                            border: '1px solid #f59e0b',
                            borderRadius: '8px',
                            padding: '12px 14px',
                            fontSize: '0.88rem',
                            width: '100%'
                        }}>
                            <strong>Unsupported Browser:</strong> Web Serial requires Google Chrome, Microsoft Edge, or Opera on desktop or Chromebook.
                        </div>
                    ) : (
                        <React.Fragment>
                            <div style={{fontSize: '0.92rem', textAlign: 'center', color: '#334155'}}>
                                Plug your <strong>{this.props.name}</strong> into a USB port, then click Connect below.
                            </div>

                            <div style={{display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center'}}>
                                <button
                                    className={styles.connectionButton}
                                    disabled={isConnecting || this.state.flashing}
                                    onClick={this.props.onConnectSerial}
                                >
                                    {isConnecting ? 'Connecting...' : 'Connect via USB'}
                                </button>
                                {this.props.extensionId === 'esp32' && (
                                    <button
                                        className={styles.connectionButton}
                                        disabled={isConnecting || this.state.flashing}
                                        style={{background: '#64748b'}}
                                        onClick={this.props.onConnectSerialAny}
                                    >
                                        Connect (Any Port)
                                    </button>
                                )}
                            </div>
                        </React.Fragment>
                    )}

                    {err && err.code !== 'CANCELLED' && (
                        <div style={{
                            background: '#fee2e2',
                            color: '#991b1b',
                            border: '1px solid #f87171',
                            borderRadius: '8px',
                            padding: '10px 12px',
                            fontSize: '0.84rem',
                            width: '100%'
                        }}>
                            <strong>{err.code === 'FIRMWARE_MISMATCH' ? 'Companion firmware not detected:' : 'Connection error:'}</strong>{' '}
                            {err.message}
                        </div>
                    )}

                    {fw && (
                        <div style={{
                            width: '100%',
                            marginTop: '6px',
                            paddingTop: '12px',
                            borderTop: '1px solid #e2e8f0'
                        }}>
                            <div style={{fontSize: '0.82rem', fontWeight: 700, marginBottom: '8px', color: '#475569'}}>
                                First time or wrong firmware? Flash companion firmware directly:
                            </div>

                            {this.state.firmwares.length > 1 && (
                                <select
                                    disabled={this.state.flashing}
                                    style={{
                                        width: '100%',
                                        padding: '6px 8px',
                                        marginBottom: '8px',
                                        borderRadius: '6px',
                                        border: '1px solid #cbd5e1',
                                        fontSize: '0.85rem'
                                    }}
                                    value={this.state.selectedId}
                                    onChange={this.handleTargetChange}
                                >
                                    {this.state.firmwares.map(item => (
                                        <option
                                            key={item.id}
                                            value={item.id}
                                        >
                                            {item.name}
                                        </option>
                                    ))}
                                </select>
                            )}

                            <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                                <button
                                    className={styles.connectionButton}
                                    disabled={this.state.flashing || isConnecting}
                                    style={{background: '#0fbd8c', fontSize: '0.84rem', padding: '8px 12px'}}
                                    onClick={this.handleFlash}
                                >
                                    {this.state.flashing ? `Flashing (${this.state.flashProgress}%)...` : `Flash ${fw.name}`}
                                </button>
                                <button
                                    className={styles.connectionButton}
                                    disabled={this.state.flashing}
                                    style={{background: '#475569', fontSize: '0.84rem', padding: '8px 12px'}}
                                    onClick={this.handleDownload}
                                >
                                    Download {fw.file}
                                </button>
                            </div>

                            {this.state.flashing && (
                                <div style={{
                                    width: '100%',
                                    height: '8px',
                                    background: '#e2e8f0',
                                    borderRadius: '999px',
                                    overflow: 'hidden',
                                    marginTop: '8px'
                                }}>
                                    <div style={{
                                        width: `${this.state.flashProgress}%`,
                                        height: '100%',
                                        background: '#0fbd8c',
                                        transition: 'width 0.15s ease'
                                    }} />
                                </div>
                            )}

                            {this.state.flashStatus && (
                                <div style={{fontSize: '0.82rem', color: '#047857', marginTop: '6px'}}>
                                    {this.state.flashStatus}
                                </div>
                            )}

                            {this.state.flashError && (
                                <div style={{fontSize: '0.82rem', color: '#b91c1c', marginTop: '6px'}}>
                                    {this.state.flashError}
                                </div>
                            )}
                        </div>
                    )}
                </Box>
            </Box>
        );
    }
}

WebSerialStep.propTypes = {
    extensionId: PropTypes.string.isRequired,
    isConnecting: PropTypes.bool,
    lastError: PropTypes.shape({
        code: PropTypes.string,
        message: PropTypes.string
    }),
    name: PropTypes.node,
    onConnectSerial: PropTypes.func.isRequired,
    onConnectSerialAny: PropTypes.func
};

export default WebSerialStep;
