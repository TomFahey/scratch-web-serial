import PropTypes from 'prop-types';
import React from 'react';
import keyMirror from 'keymirror';

import Box from '../box/box.jsx';
import Modal from '../../containers/modal.jsx';

import ScanningStep from '../../containers/scanning-step.jsx';
import AutoScanningStep from '../../containers/auto-scanning-step.jsx';
import ConnectingStep from './connecting-step.jsx';
import ConnectedStep from './connected-step.jsx';
import ErrorStep from './error-step.jsx';
import UnavailableStep from './unavailable-step.jsx';
import UpdatePeripheralStep from './update-peripheral-step.jsx';
import WebSerialStep from './webserial-step.jsx';

import styles from './connection-modal.css';

const PHASES = keyMirror({
    scanning: null,
    connecting: null,
    connected: null,
    error: null,
    unavailable: null,
    updatePeripheral: null
});

const ConnectionModalComponent = props => (
    <Modal
        className={styles.modalContent}
        contentLabel={props.name}
        headerClassName={styles.header}
        headerImage={props.connectionSmallIconURL}
        id="connectionModal"
        onHelp={props.onHelp}
        onRequestClose={props.onCancel}
    >
        <Box className={styles.body}>
            {props.useWebSerial && props.phase !== PHASES.connected && (
                <WebSerialStep
                    extensionId={props.extensionId}
                    isConnecting={props.phase === PHASES.connecting}
                    lastError={props.lastError}
                    name={props.name}
                    onConnectSerial={props.onConnectSerial}
                    onConnectSerialAny={props.onConnectSerialAny}
                />
            )}
            {!props.useWebSerial && props.phase === PHASES.scanning && !props.useAutoScan && <ScanningStep {...props} />}
            {!props.useWebSerial && props.phase === PHASES.scanning && props.useAutoScan && <AutoScanningStep {...props} />}
            {!props.useWebSerial && props.phase === PHASES.connecting && <ConnectingStep {...props} />}
            {props.phase === PHASES.connected && <ConnectedStep {...props} />}
            {!props.useWebSerial && props.phase === PHASES.error && <ErrorStep {...props} />}
            {!props.useWebSerial && props.phase === PHASES.unavailable && <UnavailableStep {...props} />}
            {!props.useWebSerial && props.phase === PHASES.updatePeripheral && <UpdatePeripheralStep {...props} />}
        </Box>
    </Modal>
);

ConnectionModalComponent.propTypes = {
    connectingMessage: PropTypes.node.isRequired,
    connectionSmallIconURL: PropTypes.string,
    connectionTipIconURL: PropTypes.string,
    extensionId: PropTypes.string,
    lastError: PropTypes.shape({
        code: PropTypes.string,
        message: PropTypes.string
    }),
    name: PropTypes.node,
    onCancel: PropTypes.func.isRequired,
    onConnectSerial: PropTypes.func,
    onConnectSerialAny: PropTypes.func,
    onHelp: PropTypes.func.isRequired,
    phase: PropTypes.oneOf(Object.keys(PHASES)).isRequired,
    title: PropTypes.string.isRequired,
    useAutoScan: PropTypes.bool.isRequired,
    useWebSerial: PropTypes.bool
};

ConnectionModalComponent.defaultProps = {
    connectingMessage: 'Connecting'
};

export {
    ConnectionModalComponent as default,
    PHASES
};
