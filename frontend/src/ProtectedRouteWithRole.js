import React, { useState, useEffect } from "react";
// import { useNavigate } from "react-router-dom";
import { Navigate, useLocation } from "react-router-dom";
import { jwtDecode } from "jwt-decode";
import axios from "axios";
import PropTypes from "prop-types";

const SIGN_IN_PATH = "/authentication/sign-in";

// Returns the stored JWT if it is present, well formed and not expired.
// Otherwise clears it and returns null.
const getValidToken = () => {
  const token = localStorage.getItem("jwt");
  if (!token) return null;

  try {
    const decoded = jwtDecode(token);
    if (!decoded.exp || decoded.exp * 1000 < Date.now()) {
      localStorage.removeItem("jwt");
      return null;
    }
    return token;
  } catch (err) {
    console.error("Token error:", err);
    localStorage.removeItem("jwt");
    return null;
  }
};

const ProtectedRouteWithRole = ({ element: Component, requiredRole }) => {
  const location = useLocation();
  const [token] = useState(getValidToken);

  // "checking" | "allowed" | "denied" | "signed-out"
  const [status, setStatus] = useState(token ? "checking" : "signed-out");

  useEffect(() => {
    if (!token) return undefined;
     let cancelled = false;
      axios
        .get("/api/auth/current-user", {
          headers: { Authorization: `Bearer ${token}` },
        })
        .then((res) => {
          if (cancelled) return;
          setStatus(res.data.role === requiredRole ? "allowed" : "denied");
        })
        .catch((err) => {
          if (cancelled) return;
          // The server rejected the token (revoked, wrong secret, admin removed, backend unreachable...). Treat the user as signed out instead of leaving them on "Loading..." forever.
          console.error("Could not verify user:", err);
          localStorage.removeItem("jwt");

          setStatus("signed-out");
        });

    return () => {
      cancelled = true;
    };
  }, [token, requiredRole]);

  if (status === "signed-out") {
    return <Navigate to={SIGN_IN_PATH} state={{ from: location }} />;
  }
  if (status === "checking") {
    return <div>Loading...</div>;
  }
  if (status === "denied") {
    return <div>Access denied</div>;
  }

  return <Component />;
};

ProtectedRouteWithRole.propTypes = {
  element: PropTypes.elementType.isRequired,
  requiredRole: PropTypes.string.isRequired,
};

export default ProtectedRouteWithRole;
